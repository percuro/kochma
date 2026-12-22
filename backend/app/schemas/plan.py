"""The meal plan as the API sends and takes it: meals, entries, "what can I cook?", shopping for the plan."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.cost import WeekCost
from app.schemas.kitchen import ProductRef, RecipeSummary, Short, UnitRead, _cleaned
from app.services.ingredient_parser import clean
from app.services.quantity import Amount

MealKind = Literal["breakfast", "main", "snack"]


class SlotRead(BaseModel):
    id: int
    name: str
    position: int
    # breakfast, main or snack; None: something else
    kind: MealKind | None = None


def _slot_name(value: str | None) -> str | None:
    if value is not None and not (value := clean(value)):
        raise ValueError("empty")
    return value


class SlotWrite(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    kind: MealKind | None = None

    _name = field_validator("name")(_slot_name)


class SlotUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    # Sent as null: something else
    kind: MealKind | None = None

    _name = field_validator("name")(_slot_name)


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


class PrepMealRead(BaseModel):
    id: int
    day: date
    slot_id: int | None
    servings: int | None
    done: bool


class PrepRead(BaseModel):
    """A recipe cooked ahead for later meals (meal prep)."""

    meals: list[PrepMealRead]
    # Portions frozen on purpose, beyond the meals
    freeze: int
    # When it is cooked: portions to keep, and how many of them go into the freezer (meals further
    # away than leftovers keep, and those frozen on purpose)
    leftovers: int
    to_freezer: int


class PrepEntryRead(BaseModel):
    """Leftovers of a recipe cooked ahead: the entry of the day it is cooked."""

    id: int
    day: date
    slot_id: int | None
    done: bool


class PrepMealWrite(BaseModel):
    day: date
    slot_id: int | None = None
    servings: int = Field(ge=1, le=99)


class PrepWrite(BaseModel):
    """The meals a planned recipe is cooked ahead for; all at once (empty: not cooked ahead)."""

    meals: list[PrepMealWrite] = Field(max_length=21)
    freeze: int = Field(default=0, ge=0, le=99)
    version: int | None = None


class EntryRead(BaseModel):
    id: int
    day: date
    slot_id: int | None
    position: int
    kind: Literal["recipe", "leftovers", "note", "product"]
    # The recipe's title, the name of the leftovers or the product, or the note
    title: str | None
    # None for leftovers and notes, and when the recipe has been deleted
    recipe: RecipeSummary | None
    product_id: int | None
    # Something from the pantry: how much (None: some), in which unit (None: pieces)
    amount: Amount | None = None
    unit: UnitRead | None = None
    # …and whether the pantry has it: enough, short, missing, unknown; None when not kept count of
    stock_state: Literal["enough", "short", "missing", "unknown"] | None = None
    servings: int | None
    note: str | None
    done: bool
    # Its ingredients were put on the shopping list
    shopped: bool
    # For a recipe not yet cooked
    cover: CoverRead | None
    leftovers: LeftoversRead | None
    # A recipe cooked ahead for later meals
    prep: PrepRead | None = None
    # Leftovers planned when their recipe is cooked ahead
    prep_entry: PrepEntryRead | None = None
    version: int


class EntryDone(EntryRead):
    # The batch in the pantry's journal when leftovers or something from the pantry were eaten (to undo)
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
    # None for leftovers of a recipe that has been deleted
    recipe_id: int | None
    title: str
    # Only in the freezer (or not enough outside it): take out today
    thaw: list[str]
    # The recipe's own note for the day before
    prep_ahead: str | None
    # Missing or not enough, and not on the shopping list
    missing: list[str]
    # Cooked ahead for later meals: how many portions to cook
    cook_ahead: int | None = None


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
    # What the week costs, by the last prices
    cost: WeekCost | None = None


class EntryWrite(BaseModel):
    day: date
    slot_id: int | None = None
    kind: Literal["recipe", "leftovers", "note", "product"]
    recipe_id: int | None = None
    # Leftovers: their product (from the week's ``leftovers``); something from the pantry: the product
    product_id: int | None = None
    # Something from the pantry: how much (left out: some) of which unit (left out: pieces)
    amount: Amount | None = None
    unit_id: int | None = None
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
    # Something from the pantry
    amount: Amount | None = None
    unit_id: int | None = None
    # The version the change was made on; left out, the change is taken whatever happened in between
    version: int | None = None

    _note = field_validator("note")(_cleaned)


class DoneWrite(BaseModel):
    done: bool = True


class SuggestionRead(BaseModel):
    recipe: RecipeSummary
    cover: CoverRead
    # Suits the meal asked about (slot_id)
    fits: bool = False


class ProposalKeep(BaseModel):
    day: date
    slot_id: int
    recipe_id: int


class ProposalWrite(BaseModel):
    start: date
    end: date
    # The meals to fill
    slot_ids: list[int] = Field(min_length=1, max_length=12)
    # Left out: each recipe's own portions
    servings: int | None = Field(default=None, ge=1, le=999)
    # The same seed gives the same week
    seed: int = Field(default=0, ge=0, le=1_000_000)
    # Proposals that stay as they are, and recipes not wanted ("another one")
    keep: list[ProposalKeep] = Field(default_factory=list, max_length=100)
    skip: list[int] = Field(default_factory=list, max_length=500)
    # A wish (POST …/plan/proposal/wish): recipes to put forward and to leave out
    prefer: list[int] = Field(default_factory=list, max_length=500)
    avoid: list[int] = Field(default_factory=list, max_length=500)
    # Put forward what costs less per portion than the household's recipes usually do
    cheap: bool = False


class RepeatWrite(BaseModel):
    # Any day of the week to repeat
    source: date
    start: date
    end: date


class ReasonRead(BaseModel):
    """Why a recipe is proposed: wished (asked for), uses_soon (``names`` run out soon), all_there
    (nothing to buy), liked (``rating``), long_ago (``days`` since it was cooked), never (not cooked
    yet), quick (``minutes``), suits_all (nobody dislikes it), repeated (from the repeated week),
    cheap (a portion costs ``cents``, less than the household's recipes usually do)."""

    code: Literal[
        "wished", "uses_soon", "all_there", "liked", "long_ago", "never", "quick", "suits_all", "repeated", "cheap"
    ]
    cents: int | None = None
    names: list[str] | None = None
    days: int | None = None
    minutes: int | None = None
    rating: float | None = None


class ProposedRead(BaseModel):
    day: date
    slot_id: int | None
    recipe: RecipeSummary
    servings: int
    cover: CoverRead
    reasons: list[ReasonRead]
    # Sent as ``keep`` and still there
    kept: bool = False


class OpenMeal(BaseModel):
    day: date
    slot_id: int


class Proposal(BaseModel):
    start: date
    end: date
    items: list[ProposedRead]
    # Free meals no recipe was left for
    open: list[OpenMeal]


class WishWrite(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class WishRead(BaseModel):
    """What a wish means for this household's recipes; goes into the proposal as ``prefer``/``avoid``."""

    prefer: list[int]
    avoid: list[int]
    # One sentence of the model on how it read the wish, in the wish's language
    note: str | None = None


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
    # What the pantry has towards it in a word: enough, short, missing, or unknown (a unit it cannot
    # convert); None when it keeps no count
    stock_state: str | None = None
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
    # app.models.plan.KINDS; part of the stable API, so spelled out (new kinds may be added)
    kind: Literal["recipe", "leftovers", "product", "note"]
    title: str | None
    recipe_id: int | None
    servings: int | None
    # Something from the pantry: how much (None: some) and in which unit (None: pieces)
    amount: Amount | None = None
    unit: str | None = None
    done: bool
    # When in the day the meal is, as far as the household's meals tell: breakfast in the morning,
    # the first of several main meals at midday, the other main meals (or the only one) in the
    # evening. None: a snack, a meal of another kind, or an entry outside the meals
    daytime: Literal["morning", "midday", "evening"] | None = None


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
    """The day at a glance, for other apps (Home Assistant): small and stable. `day` is the asked
    day: today, or tomorrow with ?date=."""

    day: date
    meals: list[TodayMeal]
    shopping: list[TodayShopping]
    expiring: list[TodayExpiring]


class DayMeal(TodayMeal):
    day: date


class Days(BaseModel):
    """The meals of several days, for other apps (a week or a month of a household's start page)."""

    # The household's today
    today: date
    # The asked days, both included
    start: date
    end: date
    # In the order of the days, within a day as the household orders its meals
    meals: list[DayMeal]
