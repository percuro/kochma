"""A recipe shared by a link: whoever has the link reads this one recipe, without an account.

What the link shows is the recipe as one would pass it on: title, description, ingredients, steps,
times, tags, photos and where it comes from. What the household says about it stays at home: its
notes, ratings, notes from cooking, who does not like it, the pantry. The page carries the recipe
as schema.org data too, so any recipe app (and another instance of this one) can take it over
with its import from a web address.

One link per recipe, made by a member and taken back by any member; taking it back and sharing
again gives a new address. RECIPE_SHARING=off closes every link without deleting it.
"""

import json
import secrets
from fractions import Fraction
from html import escape
from pathlib import Path

from fastapi import status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, selectinload

from app import config
from app.errors import AppError
from app.models.recipe import Ingredient, Recipe, RecipePhoto, RecipeShare
from app.services import photo_store
from app.services.access import GroupContext
from app.services.audit_service import record
from app.services.catalog_ids import license_url
from app.services.catalog_service import product_ref, unit_read

TOKEN_PATTERN = r"^[A-Za-z0-9_-]{20,64}$"


def enabled() -> bool:
    return config.recipe_sharing_enabled()


def _off() -> AppError:
    return AppError(status.HTTP_403_FORBIDDEN, "sharing_off", "Sharing recipes by link is turned off")


def _not_found() -> AppError:
    return AppError(status.HTTP_404_NOT_FOUND, "share_not_found", "This link does not lead to a recipe (any more)")


def url_of(token: str) -> str:
    return f"{config.get_public_url()}/s/{token}"


def _read(share: RecipeShare) -> dict:
    return {"url": url_of(share.token), "created_at": share.created_at}


def _recipe(ctx: GroupContext, recipe_id: int) -> Recipe:
    recipe = ctx.db.scalar(select(Recipe).where(Recipe.id == recipe_id, Recipe.group_id == ctx.group.id))
    if recipe is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "recipe_not_found", "Recipe not found")
    return recipe


def _of(ctx: GroupContext, recipe_id: int) -> RecipeShare | None:
    return ctx.db.scalar(
        select(RecipeShare).where(RecipeShare.recipe_id == recipe_id, RecipeShare.group_id == ctx.group.id)
    )


def share_read(ctx: GroupContext, recipe_id: int) -> dict | None:
    """The link of a recipe as its page shows it; None while it has none or sharing is off."""
    if not enabled():
        return None
    share = _of(ctx, recipe_id)
    return _read(share) if share is not None else None


def share(ctx: GroupContext, recipe_id: int) -> tuple[dict, bool]:
    """The link of the recipe, made now if it has none: (link, whether it was there already)."""
    if not enabled():
        raise _off()
    recipe = _recipe(ctx, recipe_id)
    found = _of(ctx, recipe.id)
    if found is not None:
        return _read(found), True
    made = RecipeShare(
        group_id=ctx.group.id, recipe_id=recipe.id, token=secrets.token_urlsafe(24), created_by=ctx.user.id
    )
    ctx.db.add(made)
    record(ctx, "recipe", recipe.id, "share", {"title": recipe.title})
    ctx.db.commit()
    ctx.db.refresh(made)
    return _read(made), False


def unshare(ctx: GroupContext, recipe_id: int) -> None:
    """Take the link back: its address never opens again."""
    recipe = _recipe(ctx, recipe_id)
    found = _of(ctx, recipe.id)
    if found is None:
        return
    ctx.db.execute(delete(RecipeShare).where(RecipeShare.id == found.id))
    record(ctx, "recipe", recipe.id, "unshare", {"title": recipe.title})
    ctx.db.commit()


# ---------- What the link shows ----------


def find(db: Session, token: str) -> Recipe:
    """The recipe behind a link; 404 for an unknown or withdrawn one, and while sharing is off."""
    recipe = None
    if enabled():
        recipe = db.scalar(
            select(Recipe)
            .join(RecipeShare, RecipeShare.recipe_id == Recipe.id)
            .where(RecipeShare.token == token)
            .options(
                selectinload(Recipe.ingredients).selectinload(Ingredient.product),
                selectinload(Recipe.ingredients).selectinload(Ingredient.unit),
                selectinload(Recipe.steps),
                selectinload(Recipe.tags),
                selectinload(Recipe.photos),
            )
        )
    if recipe is None:
        raise _not_found()
    return recipe


def public_read(recipe: Recipe) -> dict:
    return {
        "title": recipe.title,
        "description": recipe.description,
        "servings": recipe.servings,
        "prep_minutes": recipe.prep_minutes,
        "cook_minutes": recipe.cook_minutes,
        "tags": [tag.name for tag in recipe.tags],
        "ingredients": [
            {
                "id": ingredient.id,
                "section": ingredient.section,
                "amount": ingredient.amount,
                "unit": unit_read(ingredient.unit),
                "product": product_ref(ingredient.product),
                "note": ingredient.note,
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
        "source_url": recipe.source_url,
        "source_name": recipe.source_name,
        "source_license": recipe.source_license,
        "source_license_url": license_url(recipe.source_license),
        "source_credit": recipe.source_credit,
        "source_note": recipe.source_note,
    }


def photo_file(db: Session, token: str, file: str, small: bool) -> Path:
    """A photo of the shared recipe, and of no other."""
    recipe = find(db, token)
    photo = db.scalar(select(RecipePhoto).where(RecipePhoto.file == file, RecipePhoto.recipe_id == recipe.id))
    path = photo_store.path_of(recipe.group_id, file, small) if photo is not None else None
    if path is None or not path.is_file():
        raise AppError(status.HTTP_404_NOT_FOUND, "photo_not_found", "Photo not found")
    return path


# ---------- The page: the recipe as data other apps read ----------


def _amount(value: Fraction) -> str:
    """ "2", "1/2", "1 1/2": an amount as one writes it in a line."""
    whole, rest = divmod(value, 1)
    if rest == 0:
        return str(whole)
    return f"{whole} {rest}" if whole else str(rest)


def line_of(ingredient: Ingredient) -> str:
    """An ingredient as the line it was written as: "200 g Mehl, gesiebt"."""
    parts = []
    if ingredient.amount is not None:
        parts.append(_amount(ingredient.amount))
    if ingredient.unit is not None:
        many = ingredient.amount is not None and ingredient.amount > 1 and ingredient.unit.plural
        parts.append(ingredient.unit.plural if many else ingredient.unit.name)
    parts.append(ingredient.product.name)
    line = " ".join(parts)
    return f"{line}, {ingredient.note}" if ingredient.note else line


def _duration(minutes: int | None) -> str | None:
    return f"PT{minutes}M" if minutes else None


def _photo_url(token: str, photo: RecipePhoto) -> str:
    return f"{config.get_public_url()}/api/v1/shared/{token}/photos/{photo.file}"


def json_ld(recipe: Recipe, token: str) -> dict:
    """The recipe as schema.org/Recipe, the form every recipe import reads."""
    total = (recipe.prep_minutes or 0) + (recipe.cook_minutes or 0)
    data = {
        "@context": "https://schema.org",
        "@type": "Recipe",
        "name": recipe.title,
        "description": recipe.description,
        "recipeYield": str(recipe.servings),
        "prepTime": _duration(recipe.prep_minutes),
        "cookTime": _duration(recipe.cook_minutes),
        "totalTime": _duration(total),
        "keywords": ", ".join(tag.name for tag in recipe.tags) or None,
        "recipeIngredient": [line_of(ingredient) for ingredient in recipe.ingredients],
        "recipeInstructions": [{"@type": "HowToStep", "text": step.text} for step in recipe.steps],
        "image": [_photo_url(token, photo) for photo in recipe.photos] or None,
        "isBasedOn": recipe.source_url,
        "license": license_url(recipe.source_license),
        "creditText": recipe.source_credit,
    }
    return {key: value for key, value in data.items() if value is not None}


def head_of(recipe: Recipe, token: str) -> str:
    """What the page of a shared recipe carries in its head: the recipe as data, and a title,
    a sentence and a picture for the preview a messenger shows of the link."""
    # "<" never appears as itself, so nothing in a recipe can end the script element
    data = json.dumps(json_ld(recipe, token), ensure_ascii=False).replace("<", "\\u003c")
    tags = [
        f'<meta property="og:title" content="{escape(recipe.title)}">',
        '<meta property="og:type" content="article">',
    ]
    if recipe.description:
        tags.append(f'<meta property="og:description" content="{escape(recipe.description[:300])}">')
    if recipe.photos:
        tags.append(f'<meta property="og:image" content="{escape(_photo_url(token, recipe.photos[0]))}">')
    tags.append(f'<script type="application/ld+json">{data}</script>')
    return "".join(tags)
