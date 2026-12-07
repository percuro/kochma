"""Recipes of a household."""

from datetime import date
from fractions import Fraction

from fastapi import status
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.errors import AppError
from app.models.plan import MEAL_KINDS
from app.models.product import Product
from app.models.recipe import CookLog, Ingredient, Recipe, RecipePhoto, RecipeRating, RecipeTag, Step
from app.models.user import User
from app.schemas.kitchen import RecipeWrite
from app.services import idempotency, photo_store, share_service, shopping_service, stock_service, taste_service
from app.services.access import GroupContext
from app.services.audit_service import record
from app.services.auth_service import utcnow
from app.services.catalog_ids import license_url
from app.services.catalog_service import Kitchen, product_ref, unit_read
from app.services.ingredient_parser import name_key
from app.services.quantity import limited


def _query(ctx: GroupContext, *, steps: bool = True, units: bool = True):
    """Recipes with what is read of them; the list and the plan need neither steps nor (the list) units."""
    options = [
        selectinload(Recipe.ingredients).selectinload(Ingredient.product),
        selectinload(Recipe.tags),
        selectinload(Recipe.photos),
    ]
    if units:
        options.append(selectinload(Recipe.ingredients).selectinload(Ingredient.unit))
    if steps:
        options.append(selectinload(Recipe.steps))
    return select(Recipe).where(Recipe.group_id == ctx.group.id).options(*options)


def get_recipe(ctx: GroupContext, recipe_id: int) -> Recipe:
    recipe = ctx.db.scalar(_query(ctx).where(Recipe.id == recipe_id))
    if recipe is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "recipe_not_found", "Recipe not found")
    return recipe


def _cooked(ctx: GroupContext, recipe_id: int | None = None) -> dict[int, tuple[date, int]]:
    """Recipe id -> (last cooked on, how often)."""
    query = (
        select(CookLog.recipe_id, func.max(CookLog.cooked_on), func.count())
        .where(CookLog.group_id == ctx.group.id)
        .group_by(CookLog.recipe_id)
    )
    if recipe_id is not None:
        query = query.where(CookLog.recipe_id == recipe_id)
    return {row[0]: (row[1], row[2]) for row in ctx.db.execute(query)}


def _ratings(ctx: GroupContext, recipe_id: int | None = None) -> dict[int, list[dict]]:
    """Recipe id -> the ratings of the people, the highest first."""
    query = (
        select(RecipeRating.recipe_id, RecipeRating.user_id, User.display_name, RecipeRating.stars)
        .join(User, User.id == RecipeRating.user_id)
        .where(RecipeRating.group_id == ctx.group.id)
        .order_by(RecipeRating.stars.desc(), User.display_name, RecipeRating.id)
    )
    if recipe_id is not None:
        query = query.where(RecipeRating.recipe_id == recipe_id)
    result: dict[int, list[dict]] = {}
    for rid, user_id, name, stars in ctx.db.execute(query):
        result.setdefault(rid, []).append({"user_id": user_id, "name": name, "stars": stars})
    return result


# How many notes from cooking a recipe shows
COOK_NOTES = 10


def cook_notes(ctx: GroupContext, recipe_id: int) -> list[dict]:
    """What the cooks noted after cooking the recipe ("less salt next time"), the latest first."""
    rows = ctx.db.execute(
        select(CookLog.id, CookLog.cooked_on, CookLog.note, User.display_name)
        .join(User, User.id == CookLog.user_id)
        .where(CookLog.group_id == ctx.group.id, CookLog.recipe_id == recipe_id, CookLog.note.is_not(None))
        .order_by(CookLog.cooked_on.desc(), CookLog.id.desc())
        .limit(COOK_NOTES)
    )
    return [{"id": row[0], "cooked_on": row[1], "note": row[2], "name": row[3]} for row in rows]


def delete_cook_note(ctx: GroupContext, recipe_id: int, cook_log_id: int) -> None:
    """The note goes; that the recipe was cooked that day stays."""
    log = ctx.db.scalar(
        select(CookLog).where(
            CookLog.id == cook_log_id, CookLog.recipe_id == recipe_id, CookLog.group_id == ctx.group.id
        )
    )
    if log is None or log.note is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "cook_note_not_found", "Note not found")
    log.note = None
    ctx.db.commit()


def rating_fields(ratings: list[dict], user_id: int) -> dict:
    """The mean (one decimal), how many rated, and the stars of ``user_id``."""
    if not ratings:
        return {"rating": None, "rating_count": 0, "my_rating": None}
    mean = sum(item["stars"] for item in ratings) / len(ratings)
    mine = next((item["stars"] for item in ratings if item["user_id"] == user_id), None)
    return {"rating": round(mean, 1), "rating_count": len(ratings), "my_rating": mine}


def meals_of(recipe: Recipe) -> list[str]:
    return _meals(recipe.meals)


def _meals(text: str | None) -> list[str]:
    return text.split(",") if text else []


def _summary(recipe: Recipe, cooked: dict[int, tuple[date, int]]) -> dict:
    last, count = cooked.get(recipe.id, (None, 0))
    products: list[str] = []
    for ingredient in recipe.ingredients:
        if ingredient.product.name not in products:
            products.append(ingredient.product.name)
    return {
        "id": recipe.id,
        "title": recipe.title,
        "servings": recipe.servings,
        "prep_minutes": recipe.prep_minutes,
        "cook_minutes": recipe.cook_minutes,
        "tags": [tag.name for tag in recipe.tags],
        "meals": meals_of(recipe),
        "photo": recipe.photos[0].file if recipe.photos else None,
        "products": products,
        "last_cooked_on": last,
        "cooked_count": count,
        "created_at": recipe.created_at,
    }


def recipe_read(
    ctx: GroupContext,
    recipe: Recipe,
    stock: dict | None = None,
    tastes: dict | None = None,
    export: bool = False,
    cooked: dict | None = None,
    ratings: dict | None = None,
) -> dict:
    """``stock``: stock_service.coverage(ctx), ``tastes``: taste_service.conflicts(ctx), ``cooked``:
    _cooked(ctx), ``ratings``: _ratings(ctx), passed in when many recipes are read at once.
    ``export``: without what the export carries elsewhere (cook notes are in its cook log) or must
    not carry at all (a live public link)."""
    if stock is None:
        stock = stock_service.coverage(ctx, {ingredient.product_id for ingredient in recipe.ingredients})
    if tastes is None:
        tastes = taste_service.conflicts(ctx, [recipe.id])
    if cooked is None:
        cooked = _cooked(ctx, recipe.id)
    if ratings is None:
        ratings = _ratings(ctx, recipe.id)
    ratings = ratings.get(recipe.id, [])
    read = {
        **_summary(recipe, cooked),
        **rating_fields(ratings, ctx.user.id),
        "tastes": tastes.get(recipe.id, []),
        "ratings": ratings,
        "description": recipe.description,
        "source_url": recipe.source_url,
        "source_name": recipe.source_name,
        "source_license": recipe.source_license,
        "source_license_url": license_url(recipe.source_license),
        "source_credit": recipe.source_credit,
        "source_note": recipe.source_note,
        "catalog_id": recipe.catalog_id,
        "notes": recipe.notes,
        "prep_ahead": recipe.prep_ahead,
        "ingredients": [
            {
                "id": ingredient.id,
                "section": ingredient.section,
                "amount": ingredient.amount,
                "unit": unit_read(ingredient.unit),
                "product": product_ref(ingredient.product),
                "note": ingredient.note,
                "stock": stock_service.ingredient_stock(stock.get(ingredient.product_id), ingredient),
            }
            for ingredient in recipe.ingredients
        ],
        "steps": [step.text for step in recipe.steps],
        "photos": [
            {
                "id": photo.id,
                "file": photo.file,
                "width": photo.width,
                "height": photo.height,
                "credit": photo.credit,
                "license": photo.license,
                "source_url": photo.source_url,
            }
            for photo in recipe.photos
        ],
        "version": recipe.version,
        "created_by": recipe.created_by,
        "updated_at": recipe.updated_at,
    }
    if not export:
        read["cook_notes"] = cook_notes(ctx, recipe.id)
        read["share"] = share_service.share_read(ctx, recipe.id)
    return read


def list_recipes(ctx: GroupContext) -> list[dict]:
    """The summaries of all recipes, read as plain rows: with hundreds of recipes, building an
    object for every ingredient took most of the time."""
    gid = ctx.group.id
    cooked = _cooked(ctx)
    ratings = _ratings(ctx)
    tastes = taste_service.conflicts(ctx, items=False)
    products: dict[int, list[str]] = {}
    rows = ctx.db.execute(
        select(Ingredient.recipe_id, Product.name)
        .join(Product, Product.id == Ingredient.product_id)
        .where(Ingredient.group_id == gid)
        .order_by(Ingredient.recipe_id, Ingredient.position)
    )
    for recipe_id, name in rows:
        names = products.setdefault(recipe_id, [])
        if name not in names:
            names.append(name)
    tags: dict[int, list[str]] = {}
    for recipe_id, name in ctx.db.execute(
        select(RecipeTag.recipe_id, RecipeTag.name).where(RecipeTag.group_id == gid).order_by(RecipeTag.name_key)
    ):
        tags.setdefault(recipe_id, []).append(name)
    photos: dict[int, str] = {}
    for recipe_id, file in ctx.db.execute(
        select(RecipePhoto.recipe_id, RecipePhoto.file)
        .where(RecipePhoto.group_id == gid)
        .order_by(RecipePhoto.position.desc(), RecipePhoto.id.desc())
    ):
        photos[recipe_id] = file
    recipes = ctx.db.execute(
        select(
            Recipe.id,
            Recipe.title,
            Recipe.servings,
            Recipe.prep_minutes,
            Recipe.cook_minutes,
            Recipe.created_at,
            Recipe.meals,
        )
        .where(Recipe.group_id == gid)
        .order_by(func.lower(Recipe.title), Recipe.id)
    )
    result = []
    for row in recipes:
        last, count = cooked.get(row.id, (None, 0))
        result.append(
            {
                "id": row.id,
                "title": row.title,
                "servings": row.servings,
                "prep_minutes": row.prep_minutes,
                "cook_minutes": row.cook_minutes,
                "tags": tags.get(row.id, []),
                "meals": _meals(row.meals),
                "photo": photos.get(row.id),
                "products": products.get(row.id, []),
                "last_cooked_on": last,
                "cooked_count": count,
                "created_at": row.created_at,
                **rating_fields(ratings.get(row.id, []), ctx.user.id),
                "tastes": tastes.get(row.id, []),
            }
        )
    return result


def _recipe_exists(ctx: GroupContext, recipe_id: int) -> None:
    if ctx.db.scalar(select(Recipe.id).where(Recipe.id == recipe_id, Recipe.group_id == ctx.group.id)) is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "recipe_not_found", "Recipe not found")


def ratings_read(ctx: GroupContext, recipe_id: int) -> dict:
    ratings = _ratings(ctx, recipe_id).get(recipe_id, [])
    return {**rating_fields(ratings, ctx.user.id), "ratings": ratings}


def rate(ctx: GroupContext, recipe_id: int, stars: int) -> dict:
    """The own rating of a recipe; a second one replaces the first."""
    _recipe_exists(ctx, recipe_id)
    for attempt in range(2):
        own = ctx.db.scalar(
            select(RecipeRating).where(RecipeRating.recipe_id == recipe_id, RecipeRating.user_id == ctx.user.id)
        )
        if own is None:
            own = RecipeRating(group_id=ctx.group.id, recipe_id=recipe_id, user_id=ctx.user.id)
            ctx.db.add(own)
        own.stars = stars
        own.updated_at = utcnow()
        try:
            ctx.db.commit()
            break
        except IntegrityError:
            # The same person rated on another device at the same moment: update that one
            ctx.db.rollback()
            if attempt:
                raise
    return ratings_read(ctx, recipe_id)


def unrate(ctx: GroupContext, recipe_id: int) -> dict:
    _recipe_exists(ctx, recipe_id)
    ctx.db.execute(delete(RecipeRating).where(RecipeRating.recipe_id == recipe_id, RecipeRating.user_id == ctx.user.id))
    ctx.db.commit()
    return ratings_read(ctx, recipe_id)


def _fill(ctx: GroupContext, recipe: Recipe, data: RecipeWrite) -> None:
    recipe.title = data.title
    recipe.description = data.description
    recipe.servings = data.servings
    recipe.prep_minutes = data.prep_minutes
    recipe.cook_minutes = data.cook_minutes
    recipe.source_url = data.source_url
    recipe.source_name = data.source_name
    recipe.notes = data.notes
    recipe.prep_ahead = data.prep_ahead
    recipe.meals = ",".join(meal for meal in MEAL_KINDS if meal in data.meals) or None
    kitchen = Kitchen(ctx)
    ingredients = []
    for line in data.ingredients:
        parsed = kitchen.parse(line.text)
        ingredients.append(
            Ingredient(
                group_id=ctx.group.id,
                position=len(ingredients),
                section=line.section,
                amount=parsed.amount,
                unit=kitchen.unit(parsed.unit),
                product=kitchen.product(parsed.name),
                note=parsed.note,
            )
        )
    recipe.ingredients = ingredients
    recipe.steps = [
        Step(group_id=ctx.group.id, position=position, text=text) for position, text in enumerate(data.steps)
    ]
    tags: dict[str, RecipeTag] = {}
    for tag in data.tags:
        tags.setdefault(name_key(tag), RecipeTag(group_id=ctx.group.id, name=tag, name_key=name_key(tag)))
    recipe.tags = list(tags.values())


def create_recipe(ctx: GroupContext, data: RecipeWrite, key: str | None = None) -> tuple[dict, bool]:
    """Returns the recipe and whether an earlier request with ``key`` had saved it already."""
    if (earlier := idempotency.previous(ctx, key, "recipe")) is not None:
        return recipe_read(ctx, idempotency.load(ctx, earlier, get_recipe)), True
    recipe = Recipe(group_id=ctx.group.id, created_by=ctx.user.id)
    _fill(ctx, recipe, data)
    ctx.db.add(recipe)
    ctx.db.flush()
    record(ctx, "recipe", recipe.id, "create", {"title": recipe.title})
    recipe_id = idempotency.commit(ctx, key, "recipe", recipe.id)
    return recipe_read(ctx, get_recipe(ctx, recipe_id)), recipe_id != recipe.id


def update_recipe(ctx: GroupContext, recipe_id: int, data: RecipeWrite) -> dict:
    recipe = get_recipe(ctx, recipe_id)
    if data.version is not None and data.version != recipe.version:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "changed_elsewhere",
            "This was changed on another device in the meantime",
            version=recipe.version,
        )
    # The old lines go first: the new ones take their positions
    recipe.ingredients, recipe.steps, recipe.tags = [], [], []
    ctx.db.flush()
    _fill(ctx, recipe, data)
    stock_service.rename_leftovers(ctx, recipe)
    recipe.version += 1
    recipe.updated_at = utcnow()
    record(ctx, "recipe", recipe.id, "update", {"title": recipe.title})
    ctx.db.commit()
    return recipe_read(ctx, get_recipe(ctx, recipe_id))


def delete_recipe(ctx: GroupContext, recipe_id: int) -> None:
    recipe = get_recipe(ctx, recipe_id)
    record(ctx, "recipe", recipe.id, "delete", {"title": recipe.title})
    photo_store.remove_after_commit(ctx.db, [(recipe.group_id, photo.file) for photo in recipe.photos])
    ctx.db.delete(recipe)
    ctx.db.commit()


def mark_cooked(
    ctx: GroupContext,
    recipe_id: int,
    today: date,
    servings: int | None,
    used: list[stock_service.Used] | None = None,
    key: str | None = None,
    leftovers: stock_service.Leftovers | None = None,
    plan_entry_id: int | None = None,
    note: str | None = None,
) -> dict:
    """Note that the recipe was cooked; ``used`` is what it took from the pantry and ``leftovers`` what
    went back into it, booked as one batch. ``plan_entry_id``: the entry of the meal plan it was cooked
    for. ``note``: what the cook wants to remember for next time."""
    recipe = get_recipe(ctx, recipe_id)
    if idempotency.previous(ctx, key, "cooked") is not None:
        return {**recipe_read(ctx, recipe), "batch": None, "short": []}
    from app.services import plan_service

    # Cooked on a device without a connection, the entry may have been removed in the meantime: cooked all the same
    entry = plan_service.find_entry(ctx, plan_entry_id) if plan_entry_id is not None else None
    log = CookLog(
        group_id=ctx.group.id, recipe_id=recipe.id, user_id=ctx.user.id, cooked_on=today, servings=servings, note=note
    )
    ctx.db.add(log)
    booked = stock_service.cooked(ctx, recipe, used or [], leftovers, today)
    ctx.db.flush()
    if entry is not None:
        plan_service.cooked(entry, log)
    idempotency.commit(ctx, key, "cooked", log.id)
    return {**recipe_read(ctx, recipe), **booked}


def to_shopping(ctx: GroupContext, recipe_id: int, servings: int, ingredient_ids: list[int] | None) -> int:
    """Put the ingredients on the shopping list, scaled to ``servings``; returns how many lines."""
    recipe = get_recipe(ctx, recipe_id)
    wanted = None if ingredient_ids is None else set(ingredient_ids)
    factor = Fraction(servings, recipe.servings)
    added = 0
    for ingredient in recipe.ingredients:
        if wanted is not None and ingredient.id not in wanted:
            continue
        amount = None if ingredient.amount is None else limited(ingredient.amount * factor)
        shopping_service.add_line(ctx, ingredient.product, amount, ingredient.unit, recipe=recipe)
        added += 1
    ctx.db.commit()
    return added


def preview(ctx: GroupContext, lines: list[str]) -> list[dict]:
    """How lines will be understood; nothing is saved."""
    kitchen = Kitchen(ctx)
    result = []
    for text in lines:
        if not text.strip():
            continue
        parsed = kitchen.parse(text)
        result.append(
            {
                "text": text,
                "amount": parsed.amount,
                "unit": kitchen.unit_label(parsed.unit),
                "product": parsed.name,
                "known": kitchen.existing_product(parsed.name) is not None,
                "note": parsed.note,
            }
        )
    return result
