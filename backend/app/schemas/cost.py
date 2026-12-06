"""Prices and costs as the API sends and takes them. Money is whole hundredths of the household's currency."""

from typing import Annotated

from pydantic import BaseModel, Field

from app.services.cost_service import MAX_CENTS
from app.services.quantity import Amount

Cents = Annotated[int, Field(ge=0, le=MAX_CENTS)]


class Price(BaseModel):
    """``cents`` for ``amount`` of the product's stock unit."""

    cents: int
    amount: Amount


class PriceWrite(BaseModel):
    """What the product costs: ``price_cents`` for ``amount`` of a unit (left out: one of the stock
    unit). ``price_cents`` null forgets the price."""

    price_cents: Cents | None = None
    amount: Amount | None = None
    unit_id: int | None = None
    # Answer to "how much of the stock unit is one of this unit?", kept for the product
    per_unit: Amount | None = None


class CostLine(BaseModel):
    ingredient_id: int
    product: str
    product_id: int
    cents: int | None
    # counted, no_price, no_unit; to_taste (no amount) and little (a spice, a teaspoon) are neither
    # counted nor missing
    state: str
    # Converted by what a piece or a spoonful of the food typically weighs
    estimated: bool = False


class RecipeCost(BaseModel):
    currency: str
    servings: int
    # None when no ingredient has a price
    cents: int | None
    per_serving_cents: int | None
    counted: int
    of: int
    estimated: bool = False
    lines: list[CostLine]


class WeekCost(BaseModel):
    """What the week's recipes and pantry entries cost, as far as prices are known."""

    currency: str
    cents: int | None
    # Ingredients (and pantry entries) with a price, of all that have an amount
    counted: int
    of: int
    budget_cents: int | None
    # Whether the household has any price at all (without, the app does not mention costs)
    priced: bool = False


class ItemCost(BaseModel):
    item_id: int
    cents: int


class ListCost(BaseModel):
    """What the open lines of the shopping list will cost; lines whose cost cannot be told are left out."""

    currency: str
    items: list[ItemCost]
