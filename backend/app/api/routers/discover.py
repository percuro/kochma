"""Discover recipes in the catalogue that ships with the app: suggestions, search, a recipe, its picture."""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Path, Query, status
from fastapi.responses import FileResponse

from app.api.dependencies.clock import get_group_today
from app.api.dependencies.group import require_member
from app.schemas.discover import CatalogPage, CatalogRecipe
from app.services import recipe_catalog
from app.services.access import GroupContext

router = APIRouter()

CatalogId = Path(max_length=40, pattern=recipe_catalog.CATALOG_ID)
IMAGE_POLICY = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"


Meal = Literal["breakfast", "main", "snack"]


@router.get("/discover/suggestions", response_model=CatalogPage)
def suggestions(
    offset: int = Query(0, ge=0, le=5000),
    meal: Meal | None = None,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    """What suits the household today: what is in the pantry, whom it suits, a little chance."""
    return recipe_catalog.suggestions(ctx, today, offset, meal)


@router.get("/discover/search", response_model=CatalogPage)
def search(
    q: str = Query(min_length=1, max_length=200),
    lang: Literal["de", "en"] | None = None,
    offset: int = Query(0, ge=0, le=5000),
    meal: Meal | None = None,
    ctx: GroupContext = Depends(require_member),
):
    return recipe_catalog.search(ctx, q, lang, offset, meal)


@router.get("/discover/{catalog_id}", response_model=CatalogRecipe)
def read(catalog_id: str = CatalogId, ctx: GroupContext = Depends(require_member)):
    return recipe_catalog.read(ctx, catalog_id)


@router.get("/discover/{catalog_id}/image")
def image(
    catalog_id: str = CatalogId,
    size: Literal["small", "large"] = "large",
    ctx: GroupContext = Depends(require_member),
):
    return FileResponse(
        recipe_catalog.image(ctx, catalog_id, size == "small"),
        media_type="image/jpeg",
        headers={
            "Content-Security-Policy": IMAGE_POLICY,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=604800",
        },
    )


@router.put("/discover/{catalog_id}/dismissed", status_code=status.HTTP_204_NO_CONTENT)
def dismiss(catalog_id: str = CatalogId, ctx: GroupContext = Depends(require_member)):
    """Not for us: no longer suggested (search still finds it)."""
    recipe_catalog.dismiss(ctx, catalog_id)


@router.delete("/discover/{catalog_id}/dismissed", status_code=status.HTTP_204_NO_CONTENT)
def undismiss(catalog_id: str = CatalogId, ctx: GroupContext = Depends(require_member)):
    recipe_catalog.undismiss(ctx, catalog_id)
