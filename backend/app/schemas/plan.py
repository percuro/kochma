"""The meal plan as the API sends and takes it: meals, entries, "what can I cook?", shopping for the plan."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.kitchen import ProductRef, RecipeSummary, Short, UnitRead, _cleaned
from app.services.ingredient_parser import clean
from app.services.quantity import Amount


class SlotRead(BaseModel):
    id: int
    name: str
    position: int


class SlotWrite(BaseModel):
    name: str = Field(min_length=1, max_length=60)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        if not (value := clean(value)):
            raise ValueError("empty")
        return value


class SlotOrder(BaseModel):
    ids: list[int] = Field(max_length=50)


class CoverRead(BaseModel):
    """How far the pantry covers a recipe for the planned portions."""

    missing: int
    short: int
    # Ingredients the pantry cannot tell about (not decided whether it keeps them, or a unit it cannot convert)
    unknown: int
    # Nothing missing, nothing short, nothing unknown
    all_there: bool
    # Names of products that run out soon and that the recipe would use
    uses_soon: list[str]


class LeftoversRead(BaseModel):
    # Portions in the pantry
    available: Amount
    best_before: date | None


class EntryRead(BaseModel):
    id: int
    day: date
    slot_id: int | None
    position: int
    kind: Literal["recipe", "leftovers", "note"]
    # The recipe's title, the leftovers' name, or the note
    title: str | None
    # None for leftovers and notes, and when the recipe has been deleted
    recipe: RecipeSummary | None
    product_id: int | None
    servings: int | None
    note: str | None
    done: bool
    # Its ingredients were put on the shopping list
    shopped: bool
    # For a recipe not yet cooked
    cover: CoverRead | None
    leftovers: LeftoversRead | None
    version: int


class EntryDone(EntryRead):
    # The batch in the pantry's journal when leftovers were eaten (to undo)
    batch: int | None = None
    short: list[Short] = Field(default_factory=list)


class PlannedRead(BaseModel):
    entry_id: int
    day: date
    title: str | None


class ExpiringRead(BaseModel):
    product_id: int
    name: str
    entry_id: int
    best_before: date
    amount: Amount | None
    unit: UnitRead | None
    location_id: int | None
    leftovers: bool
    # Planned meals of the coming days that use it
    planned: list[PlannedRead]


class LeftoversInPantry(BaseModel):
    product_id: int
    name: str
    recipe_id: int | None
    available: Amount
    best_before: date | None


class Tomorrow(BaseModel):
    """What to do today for one of tomorrow's recipes."""

    entry_id: int
    recipe_id: int
    title: str
    # Only in the freezer (or not enough outside it): take out today
    thaw: list[str]
    # The recipe's own note for the day before
    prep_ahead: str | None
    # Missing or not enough, and not on the shopping list
    missing: list[str]


class Week(BaseModel):
    # The Monday of the week
    start: date
    today: date
    slots: list[SlotRead]
    entries: list[EntryRead]
    # What runs out soon (from today, whatever week is shown)
    expiring: list[ExpiringRead]
    # Leftovers in the pantry, to plan
    leftovers: list[LeftoversInPantry]
    # For tomorrow's recipes (always tomorrow, whatever week is shown)
    tomorrow: list[Tomorrow] = []


class EntryWrite(BaseModel):
    day: date
    slot_id: int | None = None
    kind: Literal["recipe", "leftovers", "note"]
    recipe_id: int | None = None
    # Leftovers: their product (from the week's ``leftovers``)
    product_id: int | None = None
    # Left out: the recipe's portions, or all leftovers that are there
    servings: int | None = Field(default=None, ge=1, le=999)
    note: str | None = Field(default=None, max_length=200)

    _note = field_validator("note")(_cleaned)


class EntryUpdate(BaseModel):
    day: date | None = None
    slot_id: int | None = None
    position: int | None = Field(default=None, ge=0, le=10_000)
    servings: int | None = Field(default=None, ge=1, le=999)
    note: str | None = Field(default=None, max_length=200)
    # The version the change was made on; left out, the change is taken whatever happened in between
    version: int | None = None

    _note = field_validator("note")(_cleaned)


class DoneWrite(BaseModel):
    done: bool = True


class SuggestionRead(BaseModel):
    recipe: RecipeSummary
    cover: CoverRead


class ShoppingRange(BaseModel):
    start: date
    end: date
    # Left out: every recipe entry of the days not yet cooked and not yet put on the list
    entry_ids: list[int] | None = Field(default=None, max_length=200)


class PlanEntryInRange(EntryRead):
    # Counted in the lines below
    included: bool


class NeedRead(BaseModel):
    product: ProductRef
    unit: UnitRead | None
    # None: some, without an amount
    needed: Amount | None
    # What the pantry has towards it, in the same unit; None when it cannot tell
    in_stock: Amount | None
    # The pantry keeps count of the product
    stock_known: bool
    # What the shopping list has towards it already
    on_list: Amount | None
    listed: bool
    to_buy: Amount | None
    # Nothing to buy
    covered: bool
    recipes: list[str]
    entry_ids: list[int]


class ShoppingPreview(BaseModel):
    start: date
    end: date
    entries: list[PlanEntryInRange]
    lines: list[NeedRead]


class PlanLine(BaseModel):
    product_id: int
    amount: Amount | None = None
    unit_id: int | None = None
    # The line is for one recipe only: the list shows it
    recipe_id: int | None = None


class PlanToShopping(BaseModel):
    lines: list[PlanLine] = Field(max_length=300)
    # Noted as shopped for: they are not offered again
    entry_ids: list[int] = Field(default_factory=list, max_length=200)


class PlanShoppingAdded(BaseModel):
    added: int


class TodayMeal(BaseModel):
    slot: str | None
    kind: str
    title: str | None
    recipe_id: int | None
    servings: int | None
    done: bool


class TodayShopping(BaseModel):
    id: int
    # "2 l Milch"
    text: str
    version: int


class TodayExpiring(BaseModel):
    name: str
    best_before: date
    amount: Amount | None
    unit: str | None
    leftovers: bool


class Today(BaseModel):
    """The day at a glance, for other apps (Home Assistant): small and stable."""

    day: date
    meals: list[TodayMeal]
    shopping: list[TodayShopping]
    expiring: list[TodayExpiring]
