"""Units, aisles, products, recipes and the shopping list as the API sends and takes them."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.nutrition import ProductNutrition
from app.schemas.tastes import TasteConflict
from app.services.ingredient_parser import clean
from app.services.quantity import Amount


def fields_of(model: BaseModel, sent_only: bool = False) -> dict:
    """The fields as Python values (``model_dump`` would turn amounts into text)."""
    names = model.model_fields_set if sent_only else type(model).model_fields
    return {name: getattr(model, name) for name in names}


def _cleaned(value: str | None) -> str | None:
    """Single spaces, no line breaks; empty becomes None."""
    if value is None:
        return None
    return clean(value) or None


def _text(value: str | None) -> str | None:
    """Longer text keeps its line breaks; empty becomes None."""
    if value is None:
        return None
    return value.replace("\r\n", "\n").strip() or None


class UnitRead(BaseModel):
    id: int
    name: str
    plural: str | None
    kind: str
    factor: Amount | None


class UnitListed(UnitRead):
    """A unit as the household's list of units shows it."""

    # Made from the built-in catalogue (lines find it by all its usual spellings)
    catalog: bool
    # Recipes that use it, and everything that does (lines, the list, products, barcodes)
    recipes: int
    uses: int


class UnitWrite(BaseModel):
    """Only the fields that are sent change; kind and size are set once."""

    name: str | None = Field(default=None, min_length=1, max_length=24)
    plural: str | None = Field(default=None, max_length=24)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is not None and not clean(value):
            raise ValueError("empty")
        return value


class UnitCreate(UnitWrite):
    name: str = Field(min_length=1, max_length=24)
    kind: Literal["mass", "volume", "count"]
    # Grams or millilitres one of it is; only for mass and volume
    factor: Amount | None = None

    @field_validator("factor")
    @classmethod
    def _factor(cls, value):
        if value is not None and value <= 0:
            raise ValueError("not positive")
        return value


class UnitMerge(BaseModel):
    into: int


class AisleRead(BaseModel):
    id: int
    name: str
    position: int


class AisleWrite(BaseModel):
    name: str = Field(min_length=1, max_length=60)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        if not (value := clean(value)):
            raise ValueError("empty")
        return value


class AisleOrder(BaseModel):
    ids: list[int] = Field(max_length=200)


class Picture(BaseModel):
    """A product's picture: the emoji (chosen by the household, else the one of its name, else none)
    and the file of an own photo."""

    emoji: str | None = None
    chosen: bool = False
    # File name under …/photos/{file}
    photo: str | None = None


class ProductRead(BaseModel):
    id: int
    name: str
    singular: str | None = None
    plural: str | None = None
    # Another product that is this one in the other number ("Äpfel" next to "Apfel"): the two can be merged
    same_as: int | None = None
    aisle_id: int | None
    # Recipes that use it
    recipes: int = 0
    # How the pantry keeps it (see PantryProduct)
    tracked: bool | None = None
    presence_only: bool = False
    stock_unit: UnitRead | None = None
    min_amount: Amount | None = None
    location_id: int | None = None
    shelf_days: int | None = None
    # Food groups (app.services.food_groups) for dislikes and allergies; set: by the household, else from the name
    food_groups: list[str] = []
    food_groups_set: bool = False
    # Its food in the food composition table, for nutrition values
    nutrition: ProductNutrition | None = None
    picture: Picture | None = None
    # How often it was ticked on the shopping list
    times_bought: int = 0


class ProductUpdate(BaseModel):
    """Only the fields that are sent change."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    aisle_id: int | None = None
    # Whether the pantry keeps count of it (False: never ask again)
    tracked: bool | None = None
    # Only there or used up, no amounts (salt, oil)
    presence_only: bool | None = None
    # Count it in another unit; what it has is converted (None = pieces)
    stock_unit_id: int | None = None
    # Below this (in the stock unit) it goes on the shopping list; None = no minimum
    min_amount: Amount | None = None
    location_id: int | None = None
    shelf_days: int | None = Field(default=None, ge=1, le=3650)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is not None and not clean(value):
            raise ValueError("empty")
        return value


class ProductMerge(BaseModel):
    into: int


# ---------- Recipes ----------


class ProductRef(BaseModel):
    id: int
    name: str
    # Both forms once the household wrote both ("Apfel", "Äpfel"): a line with an amount shows the one that suits it
    singular: str | None = None
    plural: str | None = None


class IngredientStock(BaseModel):
    """What the pantry has of an ingredient's product."""

    present: bool
    # In the ingredient's unit; None when the two cannot be compared (or the product has no amounts)
    available: Amount | None
    # Only there or used up, no amounts
    presence_only: bool = False


class IngredientRead(BaseModel):
    id: int
    section: str | None
    amount: Amount | None
    unit: UnitRead | None
    product: ProductRef
    note: str | None
    # None: the pantry does not keep count of the product
    stock: IngredientStock | None = None


class IngredientLine(BaseModel):
    """A line as it is written ("200 g flour, sifted"); the server takes it apart."""

    text: str = Field(min_length=1, max_length=300)
    section: str | None = Field(default=None, max_length=80)

    _section = field_validator("section")(_cleaned)


class PhotoRead(BaseModel):
    id: int
    # Its address: /v1/groups/<id>/photos/<file>, the small copy with ?size=small
    file: str
    width: int
    height: int
    # Whose picture it is, when it is not the household's own (from the catalogue)
    credit: str | None = None
    license: str | None = None
    source_url: str | None = None


class RecipeWrite(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    servings: int = Field(default=4, ge=1, le=999)
    prep_minutes: int | None = Field(default=None, ge=0, le=10_000)
    cook_minutes: int | None = Field(default=None, ge=0, le=10_000)
    source_url: str | None = Field(default=None, max_length=500, pattern=r"^https?://\S+$")
    source_name: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=10_000)
    # To do the day before: "soak the beans"
    prep_ahead: str | None = Field(default=None, max_length=300)
    # The meals it suits; the plan offers it first for those
    meals: list[Literal["breakfast", "main", "snack"]] = Field(default_factory=list, max_length=3)
    tags: list[str] = Field(default_factory=list, max_length=20)
    ingredients: list[IngredientLine] = Field(default_factory=list, max_length=200)
    steps: list[str] = Field(default_factory=list, max_length=100)
    # The version the form was opened with; a change by someone else in between is not overwritten
    version: int | None = None

    _one_line = field_validator("source_name", "prep_ahead")(_cleaned)
    _long = field_validator("description", "notes")(_text)

    @field_validator("title")
    @classmethod
    def _title(cls, value: str) -> str:
        if not (value := clean(value)):
            raise ValueError("empty")
        return value

    @field_validator("tags")
    @classmethod
    def _tags(cls, value: list[str]) -> list[str]:
        tags = [clean(tag).lstrip("#") for tag in value]
        if any(len(tag) > 40 for tag in tags):
            raise ValueError("a tag has at most 40 characters")
        return [tag for tag in tags if tag]

    @field_validator("steps")
    @classmethod
    def _steps(cls, value: list[str]) -> list[str]:
        steps = [text for text in (_text(step) for step in value) if text]
        if any(len(step) > 5000 for step in steps):
            raise ValueError("a step has at most 5000 characters")
        return steps


class RecipeSummary(BaseModel):
    id: int
    title: str
    servings: int
    prep_minutes: int | None
    cook_minutes: int | None
    tags: list[str]
    # The meals it suits (breakfast, main, snack); empty: not said
    meals: list[str] = []
    # File of the cover photo, None without one
    photo: str | None
    # Names of what goes in, for the search
    products: list[str]
    last_cooked_on: date | None
    cooked_count: int
    created_at: datetime
    # Stars of the people of the household: their mean (one decimal), how many rated, and the own
    rating: float | None = None
    rating_count: int = 0
    my_rating: int | None = None
    # Whom it does not suit (allergies first); empty when it suits everyone
    tastes: list[TasteConflict] = []


class ShareRead(BaseModel):
    """The link under which a recipe can be read without an account."""

    url: str
    created_at: datetime


class SharedIngredient(BaseModel):
    id: int
    section: str | None
    amount: Amount | None
    unit: UnitRead | None
    product: ProductRef
    note: str | None


class SharedRecipe(BaseModel):
    """A recipe as its link shows it: what one passes on, without what the household says about it."""

    title: str
    description: str | None
    servings: int
    prep_minutes: int | None
    cook_minutes: int | None
    tags: list[str]
    ingredients: list[SharedIngredient]
    steps: list[str]
    # Their address: /v1/shared/<token>/photos/<file>
    photos: list[PhotoRead]
    source_url: str | None
    source_name: str | None
    source_license: str | None = None
    source_license_url: str | None = None
    source_credit: str | None = None
    source_note: str | None = None


class RatingRead(BaseModel):
    user_id: int
    name: str
    stars: int


class CookNote(BaseModel):
    """What a cook noted after cooking the recipe."""

    # The entry of the cooking log it belongs to
    id: int
    cooked_on: date
    note: str
    name: str


class RecipeRead(RecipeSummary):
    description: str | None
    source_url: str | None
    source_name: str | None
    # Under which licence it may be passed on, whom to name, and what was changed (catalogue recipes)
    source_license: str | None = None
    source_license_url: str | None = None
    source_credit: str | None = None
    source_note: str | None = None
    catalog_id: str | None = None
    notes: str | None
    # Notes from cooking it, the latest first
    cook_notes: list[CookNote] = Field(default_factory=list)
    prep_ahead: str | None
    ingredients: list[IngredientRead]
    steps: list[str]
    photos: list[PhotoRead]
    version: int
    created_by: int
    updated_at: datetime
    # Every rating, the highest first
    ratings: list[RatingRead] = Field(default_factory=list)
    # Its link for people without an account, once someone shared it
    share: ShareRead | None = None


class RatingWrite(BaseModel):
    stars: int = Field(ge=1, le=5)


class RecipeRatings(BaseModel):
    rating: float | None
    rating_count: int
    my_rating: int | None
    ratings: list[RatingRead]


class ParseRequest(BaseModel):
    lines: list[str] = Field(max_length=200)

    @field_validator("lines")
    @classmethod
    def _lines(cls, value: list[str]) -> list[str]:
        if any(len(line) > 300 for line in value):
            raise ValueError("a line has at most 300 characters")
        return value


class ParsedLineRead(BaseModel):
    """How a line will be understood, before anything is saved."""

    text: str
    amount: Amount | None
    unit: str | None
    product: str
    # The household has this product already; otherwise saving adds it
    known: bool
    note: str | None


class ImportUrl(BaseModel):
    url: str = Field(min_length=1, max_length=2000)


class ImportPage(BaseModel):
    """What a browser read from a page the person has open: its address and the parts of the page
    that describe the recipe (JSON-LD blocks, Microdata). For sites that refuse the server."""

    url: str = Field(min_length=1, max_length=2000, pattern=r"^https?://")
    html: str = Field(min_length=1, max_length=1_000_000)


class RecipeDraft(BaseModel):
    """What a web page says about a recipe: fills the form, nothing is saved yet."""

    title: str
    description: str | None
    servings: int | None
    prep_minutes: int | None
    cook_minutes: int | None
    # None for a photo or a text without a link
    source_url: str | None
    source_name: str | None
    tags: list[str]
    ingredients: list[IngredientLine]
    steps: list[str]
    # Address of the page's photo; POST …/photos/from-url takes it over after saving
    image_url: str | None
    # What a model could not read with certainty; shown above the form, never saved
    warnings: list[str] = Field(default_factory=list)


class AiImport(BaseModel):
    """Photos (base64, any image format the app accepts) and/or a text to read a recipe from."""

    images: list[str] = Field(default_factory=list, max_length=6)
    text: str | None = Field(default=None, max_length=20_000)
    # Where the material is from (the link of a post); kept as the recipe's source
    source_url: str | None = Field(default=None, max_length=500, pattern=r"^https?://\S+$")


class AiDrafts(BaseModel):
    recipes: list[RecipeDraft]


class SocialUrl(BaseModel):
    url: str = Field(min_length=1, max_length=2000)


class SocialText(BaseModel):
    text: str
    source_url: str
    source_name: str | None


class PhotoFromUrl(BaseModel):
    url: str = Field(min_length=1, max_length=2000)


class UsedFromPantry(BaseModel):
    product_id: int
    # None: all of it (a product without amounts: used up)
    amount: Amount | None = None
    # Left out: the product's stock unit
    unit_id: int | None = None
    # The amount counts pieces (an ingredient without a unit, "2 eggs")
    pieces: bool = False
    # Answer to "how much of the stock unit is one of this unit?", kept for the product
    per_unit: Amount | None = None


class LeftoversWrite(BaseModel):
    """What was left over goes into the pantry, counted in portions."""

    servings: int = Field(ge=1, le=999)
    # Left out: today plus how long the household's leftovers keep (3 days at first)
    best_before: date | None = None
    # Left out: where the recipe's leftovers were kept before, else the first place that is not a freezer
    location_id: int | None = None
    # Of these portions, how many go into the freezer (kept 90 days); without a freezer, none
    freeze: int = Field(default=0, ge=0, le=999)


class Cooked(BaseModel):
    servings: int | None = Field(default=None, ge=1, le=999)
    # What it took from the pantry, as confirmed by the person
    used: list[UsedFromPantry] = Field(default_factory=list, max_length=200)
    leftovers: LeftoversWrite | None = None
    # Cooked for this entry of the meal plan: the entry is done
    plan_entry_id: int | None = None
    # For next time: "less salt", "ten minutes longer"
    note: str | None = Field(default=None, max_length=300)

    _note = field_validator("note")(_cleaned)


class Short(BaseModel):
    """Less was there than was used: how much was missing."""

    product_id: int
    name: str
    amount: Amount
    unit: UnitRead | None


class CookedRecipe(RecipeRead):
    # The batch in the pantry's journal (to undo), None if nothing was taken
    batch: int | None = None
    short: list[Short] = Field(default_factory=list)


class ToShopping(BaseModel):
    """Put a recipe's ingredients on the shopping list, for this many portions."""

    servings: int = Field(ge=1, le=999)
    # None = all of them
    ingredient_ids: list[int] | None = Field(default=None, max_length=200)


class ShoppingAdded(BaseModel):
    added: int


# ---------- Shopping list ----------


class RecipeRef(BaseModel):
    id: int
    title: str


class ShoppingItemRead(BaseModel):
    id: int
    product: ProductRef
    aisle_id: int | None
    amount: Amount | None
    unit: UnitRead | None
    note: str | None
    recipe: RecipeRef | None
    checked: bool
    version: int
    # Put into the pantry already (or skipped there)
    stocked: bool = False
    # Whether the pantry keeps count of the product: None = not asked yet, False = never
    tracked: bool | None = None
    picture: Picture | None = None


class ShoppingItemCreate(BaseModel):
    """A line as it is typed: "2 l milk"."""

    text: str = Field(min_length=1, max_length=300)


class ShoppingItemUpdate(BaseModel):
    """Ticking needs nothing else. Changing the line needs the version it was read with."""

    checked: bool | None = None
    text: str | None = Field(default=None, min_length=1, max_length=300)
    version: int | None = None


class ShoppingList(BaseModel):
    items: list[ShoppingItemRead]


class Cleared(BaseModel):
    removed: int
