"""The file a household export writes ("household-export/1"), as far as an import reads it.

Unknown fields are ignored, so files of later 1.x releases still read; fields added after 0.5
(unit keys, leftovers, the journal's details; in 0.7 food groups, eaters and meal prep) are
optional, so files of 0.5 read as well.
"""

from datetime import date, datetime
from fractions import Fraction
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints

from app.services.catalog_ids import CATALOG_ID
from app.services.quantity import Amount, parse_amount


def _signed(value) -> Fraction:
    """The journal's changes: "-250" took out, "0" for a count that found what was expected."""
    if isinstance(value, Fraction):
        return value
    text = str(value).strip()
    negative = text.startswith("-")
    if text.lstrip("-") == "0":
        return Fraction(0)
    amount = parse_amount(text.lstrip("-"))
    if amount is None:
        raise ValueError("not an amount, e.g. -250 or 3/2")
    return -amount if negative else amount


# An amount that may be zero or below (what a line of the journal changed, what an entry still holds)
Change = Annotated[Fraction, BeforeValidator(_signed)]

FORMAT = "household-export/1"


class _Row(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Ref(_Row):
    id: int


class HouseholdFile(_Row):
    name: str = Field(min_length=1, max_length=80)
    timezone: str | None = Field(default=None, max_length=64)
    language: str = Field(default="en", max_length=5)
    currency: str = Field(default="EUR", max_length=3)
    weekly_budget_cents: int | None = Field(default=None, ge=0, le=100_000_00)
    # Which parts it uses (1.9); a file from before has them all
    uses_pantry: bool = True
    uses_costs: bool = True
    uses_nutrition: bool = True


class UnitFile(_Row):
    id: int
    name: str = Field(min_length=1, max_length=24)
    plural: str | None = Field(default=None, max_length=24)
    kind: Literal["mass", "volume", "count"]
    factor: Amount | None = None
    key: str | None = Field(default=None, max_length=16)


class AisleFile(_Row):
    id: int
    name: str = Field(min_length=1, max_length=60)
    position: int = 0


class LocationFile(AisleFile):
    frozen: bool = False


class ProductUnitFile(_Row):
    unit_id: int
    amount: Amount


class ProductFile(_Row):
    id: int
    name: str = Field(min_length=1, max_length=120)
    singular: str | None = Field(default=None, max_length=120)
    plural: str | None = Field(default=None, max_length=120)
    # Said by the household (else they come from the name again)
    food_groups_set: bool = False
    food_groups: list[str] = Field(default_factory=list, max_length=40)
    # Its food in the food composition table, when the household chose it
    nutrition_set: bool = False
    nutrition_code: str | None = Field(default=None, max_length=8)
    # The last price: price_cents for price_amount of the stock unit
    price_cents: int | None = Field(default=None, ge=0, le=100_000_00)
    price_amount: Amount | None = None
    # Its picture: an emoji the household chose; with a photo of its own, photos.zip holds product-<id>.jpg
    emoji: str | None = Field(default=None, max_length=16)
    photo: bool = False
    # How often it was ticked on the shopping list (1.9)
    times_bought: int = Field(default=0, ge=0, le=1_000_000)
    aisle_id: int | None = None
    tracked: bool | None = None
    presence_only: bool = False
    stock_unit: Ref | None = None
    min_amount: Amount | None = None
    location_id: int | None = None
    shelf_days: int | None = Field(default=None, ge=0, le=100_000)
    units: list[ProductUnitFile] = Field(default_factory=list)
    leftover_recipe_id: int | None = None


class CodeFile(_Row):
    code: str = Field(pattern=r"^\d{8,14}$")
    product_id: int
    amount: Amount | None = None
    unit: Ref | None = None


class IngredientFile(_Row):
    section: str | None = Field(default=None, max_length=80)
    amount: Amount | None = None
    unit: Ref | None = None
    product: Ref
    note: str | None = Field(default=None, max_length=200)


class PhotoFile(_Row):
    file: str = Field(max_length=64)
    # Whose picture it is, when it is not the household's own (0.8)
    credit: str | None = Field(default=None, max_length=200)
    license: str | None = Field(default=None, max_length=40)
    source_url: str | None = Field(default=None, max_length=500)


class RecipeFile(_Row):
    id: int
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=20_000)
    servings: int = Field(default=4, ge=1, le=999)
    prep_minutes: int | None = Field(default=None, ge=0, le=100_000)
    cook_minutes: int | None = Field(default=None, ge=0, le=100_000)
    source_url: str | None = Field(default=None, max_length=500)
    source_name: str | None = Field(default=None, max_length=120)
    # What the licence of a catalogue recipe asks to keep (0.8)
    source_license: str | None = Field(default=None, max_length=40)
    source_credit: str | None = Field(default=None, max_length=300)
    source_note: str | None = Field(default=None, max_length=120)
    catalog_id: str | None = Field(default=None, max_length=40, pattern=CATALOG_ID)
    notes: str | None = Field(default=None, max_length=100_000)
    prep_ahead: str | None = Field(default=None, max_length=300)
    # The meals it suits (0.8)
    meals: list[Literal["breakfast", "main", "snack"]] = Field(default_factory=list, max_length=3)
    tags: list[str] = Field(default_factory=list, max_length=100)
    ingredients: list[IngredientFile] = Field(default_factory=list, max_length=500)
    steps: list[str] = Field(default_factory=list, max_length=500)
    photos: list[PhotoFile] = Field(default_factory=list, max_length=50)
    created_at: datetime | None = None


class CookFile(_Row):
    recipe_id: int
    cooked_on: date
    servings: int | None = Field(default=None, ge=1, le=999)
    note: str | None = Field(default=None, max_length=300)


class RatingFile(_Row):
    recipe_id: int
    stars: int


class StockFile(_Row):
    id: int | None = None
    product_id: int
    location_id: int | None = None
    amount: Change | None = None
    bought_amount: Amount | None = None
    best_before: date | None = None
    opened_on: date | None = None
    frozen_on: date | None = None
    created_at: datetime | None = None


class JournalFile(_Row):
    batch: int
    kind: Literal["purchase", "consume", "spoiled", "correct", "move", "open"]
    product_id: int
    entry_id: int | None = None
    change: Change | None = None
    presence: int | None = None
    location_id: int | None = None
    best_before: date | None = None
    opened_on: date | None = None
    frozen_on: date | None = None
    bought_amount: Amount | None = None
    price_cents: int | None = Field(default=None, ge=0, le=100_000_00)
    recipe_id: int | None = None
    created_at: datetime | None = None
    undone_at: datetime | None = None


class ShoppingFile(_Row):
    product: Ref
    amount: Amount | None = None
    unit: Ref | None = None
    note: str | None = Field(default=None, max_length=200)
    recipe: Ref | None = None
    checked: bool = False
    stocked: bool = False


class SlotFile(_Row):
    id: int
    name: str = Field(min_length=1, max_length=60)
    position: int = 0
    # breakfast, main or snack (0.8)
    kind: Literal["breakfast", "main", "snack"] | None = None


class DislikeFile(_Row):
    product_id: int | None = None
    food_group: str | None = Field(default=None, max_length=24)
    level: Literal["dislike", "allergy"] = "dislike"


class EaterFile(_Row):
    id: int
    name: str = Field(default="", max_length=60)
    # Members come along by link and say for themselves what they avoid
    member: bool = False
    dislikes: list[DislikeFile] = Field(default_factory=list, max_length=200)


class PlanFile(_Row):
    id: int | None = None
    prep_entry_id: int | None = None
    freeze: int | None = Field(default=None, ge=0, le=999)
    day: date
    slot_id: int | None = None
    position: int = 0
    kind: Literal["recipe", "leftovers", "note", "product"]
    recipe_id: int | None = None
    title: str | None = Field(default=None, max_length=200)
    product_id: int | None = None
    # Something from the pantry (0.8)
    amount: Amount | None = None
    unit_id: int | None = None
    servings: int | None = Field(default=None, ge=1, le=999)
    note: str | None = Field(default=None, max_length=200)
    done_at: datetime | None = None
    shopped_at: datetime | None = None


class StoreAisleFile(_Row):
    aisle_id: int
    hidden: bool = False


class StoreFile(_Row):
    name: str = Field(min_length=1, max_length=60)
    position: int = 0
    # The aisles the store was put in order with, first to last
    aisles: list[StoreAisleFile] = Field(default_factory=list, max_length=200)


class StapleFile(_Row):
    product_id: int
    amount: Amount | None = None
    unit_id: int | None = None
    note: str | None = Field(default=None, max_length=200)
    # The intervals the app offers (app.schemas.shops)
    every_days: Literal[7, 14, 28]
    next_on: date
    paused: bool = False


class HouseholdExportFile(_Row):
    format: Literal["household-export/1"]
    app_version: str | None = Field(default=None, max_length=40)
    exported_at: datetime | None = None
    household: HouseholdFile
    units: list[UnitFile] = Field(default_factory=list)
    aisles: list[AisleFile] = Field(default_factory=list)
    locations: list[LocationFile] = Field(default_factory=list)
    products: list[ProductFile] = Field(default_factory=list)
    product_codes: list[CodeFile] = Field(default_factory=list)
    stock: list[StockFile] = Field(default_factory=list)
    stock_log: list[JournalFile] = Field(default_factory=list)
    recipes: list[RecipeFile] = Field(default_factory=list)
    ratings: list[RatingFile] = Field(default_factory=list)
    cook_log: list[CookFile] = Field(default_factory=list)
    shopping_list: list[ShoppingFile] = Field(default_factory=list)
    # As many as a household may have (app.services.store_service.MAX_STORES)
    stores: list[StoreFile] = Field(default_factory=list, max_length=12)
    staples: list[StapleFile] = Field(default_factory=list, max_length=2000)
    meal_slots: list[SlotFile] = Field(default_factory=list)
    meal_plan: list[PlanFile] = Field(default_factory=list)
    eaters: list[EaterFile] = Field(default_factory=list)
    web_sources_hidden: list[Annotated[str, StringConstraints(max_length=40, pattern=r"^[a-z0-9-]+$")]] = Field(
        default_factory=list, max_length=100
    )


class ImportCounts(BaseModel):
    recipes: int
    photos: int
    products: int
    stock: int
    shopping: int
    plan: int


class ImportPreview(BaseModel):
    name: str
    app_version: str | None
    exported_at: datetime | None
    counts: ImportCounts
    # Ratings belong to the people who gave them: not taken over
    ratings_left_out: int
    # So do the dislikes of members (people without a login come along)
    dislikes_left_out: int = 0


class PhotoCredit(BaseModel):
    credit: str | None
    license: str | None
    source_url: str | None


class ImportDone(BaseModel):
    group_id: int
    counts: ImportCounts
    # Recipe id in the file -> id in the new household, to upload the photos from photos.zip
    recipes: dict[int, int]
    # "<recipe id in the file>-<number>" as in photos.zip -> whose picture it is (sent with the upload)
    photo_credits: dict[str, PhotoCredit] = Field(default_factory=dict)
    # Product id in the file -> id in the new household, for the products with a photo of their own
    products: dict[int, int] = Field(default_factory=dict)
