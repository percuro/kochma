from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.kitchen import IngredientLine
from app.schemas.tastes import TasteConflict
from app.services.catalog_ids import CATALOG_ID


class CatalogCard(BaseModel):
    """A catalogue recipe in a list: enough to choose, nothing of it is the household's yet."""

    id: str
    title: str
    lang: Literal["de", "en"]
    # "wikibooks" or "own" (the project's own collection)
    source: str
    servings: int | None
    minutes: int | None
    tags: list[str]
    # The meals it suits: breakfast, main, snack (may be none)
    meals: list[str] = []
    # Translated from the English Wikibooks (the page it comes from is the English one)
    translated: bool = False
    # GET …/discover/<id>/image has a picture
    image: bool
    # An own recipe not yet reviewed (shown only where CATALOG_DRAFTS is on)
    reviewed: bool
    # How many of its lines (salt, pepper and water left out) are in the pantry now
    have: int | None
    of: int | None
    # Whom it does not suit; suggestions leave out what someone is allergic to
    tastes: list[TasteConflict]
    # The household's recipe saved from it, if any
    saved_recipe_id: int | None


class CatalogPage(BaseModel):
    recipes: list[CatalogCard]
    more: bool


class ImageCredit(BaseModel):
    credit: str | None
    license: str | None
    license_url: str | None
    page: str | None


class CatalogRecipe(CatalogCard):
    description: str | None
    ingredients: list[IngredientLine]
    steps: list[str]
    notes: str | None
    prep_ahead: str | None
    prep_minutes: int | None
    cook_minutes: int | None
    # The page it comes from (None for the own collection)
    url: str | None
    license: str
    license_url: str | None
    # Whom the licence asks to name ("Wikibooks contributors"; their names are in the page's history)
    credit: str | None
    # What was changed ("Aus dem Englischen übersetzt"); kept with the saved recipe
    note: str | None = None
    image_credit: ImageCredit | None
    dismissed: bool


class FromCatalog(BaseModel):
    catalog_id: str = Field(max_length=40, pattern=CATALOG_ID)
