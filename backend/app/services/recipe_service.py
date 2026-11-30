"""Recipes of a household."""

from datetime import date
from fractions import Fraction

from fastapi import status
from sqlalchemy import func, select
from sqlalchemy.orm import selectinload

from app.errors import AppError
from app.models.recipe import CookLog, Ingredient, Recipe, RecipeTag, Step
from app.schemas.kitchen import RecipeWrite
from app.services import idempotency, photo_store, shopping_service, stock_service
from app.services.access import GroupContext
from app.services.audit_service import record
from app.services.auth_service import utcnow
from app.services.catalog_service import Kitchen, unit_read
from app.services.ingredient_parser import name_key
from app.services.quantity import limited


def _query(ctx: GroupContext):
    return (
        select(Recipe)
        .where(Recipe.group_id == ctx.group.id)
        .options(
            selectinload(Recipe.ingredients).selectinload(Ingredient.product),
            selectinload(Recipe.ingredients).selectinload(Ingredient.unit),
            selectinload(Recipe.steps),
            selectinload(Recipe.tags),
            selectinload(Recipe.photos),
        )
    )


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
        "photo": recipe.photos[0].file if recipe.photos else None,
        "products": products,
        "last_cooked_on": last,
        "cooked_count": count,
        "created_at": recipe.created_at,
    }


def recipe_read(ctx: GroupContext, recipe: Recipe, stock: dict | None = None) -> dict:
    """``stock``: stock_service.coverage(ctx), passed in when many recipes are read at once."""
    stock = stock_service.coverage(ctx) if stock is None else stock
    return {
        **_summary(recipe, _cooked(ctx, recipe.id)),
        "description": recipe.description,
        "source_url": recipe.source_url,
        "source_name": recipe.source_name,
        "notes": recipe.notes,
        "prep_ahead": recipe.prep_ahead,
        "ingredients": [
            {
                "id": ingredient.id,
                "section": ingredient.section,
                "amount": ingredient.amount,
                "unit": unit_read(ingredient.unit),
                "product": {"id": ingredient.product.id, "name": ingredient.product.name},
                "note": ingredient.note,
                "stock": stock_service.ingredient_stock(stock.get(ingredient.product_id), ingredient),
            }
            for ingredient in recipe.ingredients
        ],
        "steps": [step.text for step in recipe.steps],
        "photos": [
            {"id": photo.id, "file": photo.file, "width": photo.width, "height": photo.height}
            for photo in recipe.photos
        ],
        "version": recipe.version,
        "created_by": recipe.created_by,
        "updated_at": recipe.updated_at,
    }


def list_recipes(ctx: GroupContext) -> list[dict]:
    cooked = _cooked(ctx)
    recipes = ctx.db.scalars(_query(ctx).order_by(func.lower(Recipe.title), Recipe.id))
    return [_summary(recipe, cooked) for recipe in recipes]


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
) -> dict:
    """Note that the recipe was cooked; ``used`` is what it took from the pantry and ``leftovers`` what
    went back into it, booked as one batch. ``plan_entry_id``: the entry of the meal plan it was cooked for."""
    recipe = get_recipe(ctx, recipe_id)
    if idempotency.previous(ctx, key, "cooked") is not None:
        return {**recipe_read(ctx, recipe), "batch": None, "short": []}
    from app.services import plan_service

    # Cooked on a device without a connection, the entry may have been removed in the meantime: cooked all the same
    entry = plan_service.find_entry(ctx, plan_entry_id) if plan_entry_id is not None else None
    log = CookLog(group_id=ctx.group.id, recipe_id=recipe.id, user_id=ctx.user.id, cooked_on=today, servings=servings)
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
