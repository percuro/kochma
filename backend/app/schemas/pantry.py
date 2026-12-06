"""The pantry as the API sends and takes it: storage places, stock, bookings, the journal."""

from datetime import date, datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.cost import Cents, Price
from app.schemas.kitchen import ProductRef, Short, UnitRead
from app.services.ingredient_parser import clean
from app.services.quantity import Amount


class LocationRead(BaseModel):
    id: int
    name: str
    position: int
    # A freezer: what goes in notes the day it was frozen
    frozen: bool


class LocationWrite(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    frozen: bool = False

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        if not (value := clean(value)):
            raise ValueError("empty")
        return value


class LocationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    frozen: bool | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, value: str | None) -> str | None:
        if value is not None and not clean(value):
            raise ValueError("empty")
        return value


class LocationOrder(BaseModel):
    ids: list[int] = Field(max_length=100)


class StockEntryRead(BaseModel):
    id: int
    location_id: int | None
    # In the product's stock unit; None for a product that is only there or not
    amount: Amount | None
    best_before: date | None
    opened_on: date | None
    frozen_on: date | None
    created_at: datetime


class OwnUnit(BaseModel):
    unit: UnitRead
    # One ``unit`` is this much of the stock unit
    amount: Amount


class Picture(BaseModel):
    emoji: str | None = None
    chosen: bool = False
    # File name under …/photos/{file}
    photo: str | None = None


class PictureWrite(BaseModel):
    """The emoji the household wants; None: the one of the product's name again."""

    emoji: str | None = Field(default=None, min_length=1, max_length=16)


class PantryProduct(BaseModel):
    product: ProductRef
    tracked: bool | None
    presence_only: bool
    # Leftovers of a recipe, counted in portions
    leftovers: bool = False
    # None: counted in pieces
    unit: UnitRead | None
    # None for a product that is only there or not
    total: Amount | None
    present: bool
    # What the entries there now were bought with: what the gauge compares to without a minimum
    bought: Amount | None
    min_amount: Amount | None
    # Below its minimum
    low: bool
    location_id: int | None
    shelf_days: int | None
    units: list[OwnUnit]
    # Sent back with a count (stocktaking)
    version: int
    # In the order they are used: opened first, then the earliest date
    entries: list[StockEntryRead]
    # The last price, for an amount of the stock unit
    price: Price | None = None
    # Its picture: the emoji (chosen by the household, else the one of its name, else none) and the file of an own photo
    picture: Picture | None = None


class SoonRead(BaseModel):
    product_id: int
    name: str
    entry_id: int
    best_before: date


class Pantry(BaseModel):
    locations: list[LocationRead]
    products: list[PantryProduct]
    # Past its date or within three days
    soon: list[SoonRead]


class Booked(BaseModel):
    # The batch in the journal, for undo; None when there was nothing to book
    batch: int | None
    # Less was there than was taken
    short: list[Short] = Field(default_factory=list)
    # The same booking had arrived before (Idempotency-Key): nothing was booked again
    replayed: bool = False


class PurchasedRead(Booked):
    product_id: int


class Purchase(BaseModel):
    """Book something in: a typed line ("500 g Mehl") or a product with an amount and unit."""

    text: str | None = Field(default=None, min_length=1, max_length=300)
    product_id: int | None = None
    amount: Amount | None = None
    unit_id: int | None = None
    # Default: the product's usual place
    location_id: int | None = None
    # Default: today plus the product's usual shelf life
    best_before: date | None = None
    # Answer to "how much of the stock unit is one of this unit?", kept for the product
    per_unit: Amount | None = None
    # What was paid for it; becomes the product's price
    price_cents: Cents | None = None

    @model_validator(mode="after")
    def _what(self):
        if (self.text is None) == (self.product_id is None):
            raise ValueError("send either text or product_id")
        return self


class Consume(BaseModel):
    """Take something out: an amount (oldest first), a whole entry, or everything (no amount)."""

    product_id: int
    amount: Amount | None = None
    # Left out: the product's stock unit
    unit_id: int | None = None
    # The amount counts pieces (no unit)
    pieces: bool = False
    entry_id: int | None = None
    # Thrown away instead of used
    spoiled: bool = False
    per_unit: Amount | None = None


class EntryUpdate(BaseModel):
    """Only the fields that are sent change."""

    location_id: int | None = None
    best_before: date | None = None
    opened: bool | None = None


class Count(BaseModel):
    """Stocktaking: this much is there, in one place or everywhere."""

    product_id: int
    # The product's version as it was read; a booking made since is not overwritten
    version: int
    # None: none there
    amount: Amount | None = None
    unit_id: int | None = None
    # For a product that is only there or not
    present: bool | None = None
    location_id: int | None = None
    per_unit: Amount | None = None


class PutAway(BaseModel):
    """One ticked line of the shopping list going into the pantry."""

    item_id: int
    # Leave out amount and unit to take the line's
    amount: Amount | None = None
    unit_id: int | None = None
    location_id: int | None = None
    best_before: date | None = None
    per_unit: Amount | None = None
    # What was paid for the line; becomes the product's price
    price_cents: Cents | None = None
    # Not now
    skip: bool = False
    # Never keep count of this product
    never: bool = False


class PutAwayRequest(BaseModel):
    lines: list[PutAway] = Field(max_length=200)


class ToPutAway(BaseModel):
    item_ids: list[int]


class Suggestion(BaseModel):
    """What cooking takes from the pantry for one ingredient."""

    ingredient_id: int
    product: ProductRef
    presence_only: bool
    # Scaled to the portions, in the ingredient's unit
    amount: Amount | None
    unit: UnitRead | None
    # The same in the product's stock unit; None when it cannot be converted
    stock_amount: Amount | None
    stock_unit: UnitRead | None
    available: Amount | None
    present: bool
    # enough, short, missing, or unknown (the units cannot be compared)
    state: str


class JournalLine(BaseModel):
    id: int
    batch: int
    kind: str
    product: ProductRef
    change: Amount | None = None
    presence: int | None
    # A purchase put away with what was paid
    price_cents: int | None = None
    recipe_id: int | None
    user: str | None
    created_at: datetime
    undone: bool


class Journal(BaseModel):
    lines: list[JournalLine]
    # Pass as ``before`` for the next page; None at the end
    next: int | None


class OwnUnitWrite(BaseModel):
    unit_id: int
    amount: Amount


class OwnUnits(BaseModel):
    units: list[OwnUnitWrite] = Field(max_length=50)
