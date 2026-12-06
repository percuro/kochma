"""What things cost: a recipe's portion, a week of the plan, the open shopping list.

A product has at most one price: the last one, ``price_cents`` paid for ``price_amount`` of its stock
unit. It comes from putting the shopping away with what was paid, or from what the household said on
the product's page. Everything here is that price times an amount, so everything here is an
estimate, and says what it could not count:

- ``no_price``: nobody has said what the product costs
- ``no_unit``: the line's unit cannot be converted into the unit the product is counted in
  (onions bought by the kilo and used by the piece are converted by what an onion typically
  weighs, as for the nutrition values; such a line says that it is ``estimated``)
- ``to_taste``: a line without an amount (salt, oil for frying) costs next to nothing; it is neither
  counted nor missing
- ``little``: the same for what has no price and hardly could have one worth counting: a spice,
  water, a pinch or a teaspoon of anything

Money is kept in whole hundredths of the household's currency; sums are exact until they are shown.
"""

from collections.abc import Iterable
from fractions import Fraction
from math import floor

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models.plan import KIND_PRODUCT, KIND_RECIPE, PlanEntry
from app.models.product import Product, Unit
from app.models.recipe import Recipe
from app.models.shopping import ShoppingItem
from app.services import nutrition_service, units
from app.services.access import GroupContext

# The currencies offered: those counted in hundredths
CURRENCIES = ("EUR", "CHF", "USD", "GBP", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "CAD", "AUD")
MAX_CENTS = 100_000_00

COUNTED = "counted"
NO_PRICE = "no_price"
NO_UNIT = "no_unit"
TO_TASTE = "to_taste"
LITTLE = "little"
# Units so small that what they measure is not missed in a sum
_SMALL_UNITS = frozenset({"tsp", "pinch", "dash"})


def unit_price(product: Product) -> Fraction | None:
    """Hundredths per one of the product's stock unit."""
    if product.price_cents is None or not product.price_amount:
        return None
    return Fraction(product.price_cents) / product.price_amount


def price_read(product: Product) -> dict | None:
    if unit_price(product) is None:
        return None
    return {"cents": product.price_cents, "amount": product.price_amount}


def _typical(product: Product, amount: Fraction, unit: Unit | None) -> Fraction | None:
    """``amount`` of ``unit`` in the stock unit by way of typical weights: what a piece of the food
    weighs, what a spoonful of it weighs (app.services.nutrition_service)."""
    found = nutrition_service.chosen(product)
    line, _ = nutrition_service.grams_of(product, amount, unit, found, None)
    one, _ = nutrition_service.grams_of(product, Fraction(1), product.stock_unit, found, None)
    if not line or not one:
        return None
    return Fraction(line / one).limit_denominator(10_000)


def _costs_little(product: Product, unit: Unit | None) -> bool:
    if unit is not None and unit.key in _SMALL_UNITS:
        return True
    found = nutrition_service.chosen(product)
    return found.nothing or (found.known is not None and found.known.to_taste)


def of_amount(product: Product, amount: Fraction | None, unit: Unit | None) -> tuple[Fraction | None, str, bool]:
    """What ``amount`` of the product costs, how that went, and whether typical weights were needed."""
    if amount is None:
        return None, TO_TASTE, False
    price = unit_price(product)
    if price is None:
        return None, LITTLE if _costs_little(product, unit) else NO_PRICE, False
    counted = units.in_stock_unit(product, amount, unit)
    if counted is not None:
        return counted * price, COUNTED, False
    counted = _typical(product, amount, unit)
    if counted is None:
        return None, NO_UNIT, False
    return counted * price, COUNTED, True


def cents(value: Fraction | None) -> int | None:
    """Whole hundredths, a half rounded up (as on a receipt, not to the even number)."""
    return None if value is None else floor(value + Fraction(1, 2))


class Sum:
    """A sum that knows how much of it is known."""

    def __init__(self) -> None:
        self.total = Fraction(0)
        self.counted = 0
        self.of = 0
        self.estimated = False

    def add(self, value: Fraction | None, state: str, estimated: bool = False) -> None:
        if state in (TO_TASTE, LITTLE):
            return
        self.of += 1
        if value is not None:
            self.counted += 1
            self.total += value
            self.estimated = self.estimated or estimated

    def take(self, other: "Sum", times: Fraction | int = 1) -> None:
        self.total += other.total * times
        self.counted += other.counted
        self.of += other.of
        self.estimated = self.estimated or other.estimated

    def read(self) -> dict:
        return {"cents": cents(self.total) if self.counted else None, "counted": self.counted, "of": self.of}


def _recipe_sum(recipe: Recipe) -> Sum:
    found = Sum()
    for ingredient in recipe.ingredients:
        found.add(*of_amount(ingredient.product, ingredient.amount, ingredient.unit))
    return found


def per_serving(recipe: Recipe) -> Fraction | None:
    """What one portion costs, as far as it is known; None when nothing of it is."""
    found = _recipe_sum(recipe)
    return found.total / recipe.servings if found.counted else None


def of_recipe(ctx: GroupContext, recipe: Recipe) -> dict:
    """What the recipe and one portion of it cost, with how each ingredient went into it."""
    found = Sum()
    lines = []
    for ingredient in recipe.ingredients:
        product = ingredient.product
        value, state, estimated = of_amount(product, ingredient.amount, ingredient.unit)
        found.add(value, state, estimated)
        lines.append(
            {
                "ingredient_id": ingredient.id,
                "product": product.name,
                "product_id": product.id,
                "cents": cents(value),
                "state": state,
                "estimated": estimated,
            }
        )
    known = bool(found.counted)
    return {
        "currency": ctx.group.currency,
        "servings": recipe.servings,
        "cents": cents(found.total) if known else None,
        "per_serving_cents": cents(found.total / recipe.servings) if known else None,
        "counted": found.counted,
        "of": found.of,
        "estimated": found.estimated,
        "lines": lines,
    }


def of_entries(ctx: GroupContext, entries: Iterable[PlanEntry], recipes: dict[int, Recipe]) -> dict:
    """What these entries of the plan cost: recipes for the portions planned, and what is taken from
    the pantry as it is. Leftovers were paid for when they were cooked."""
    found = Sum()
    for entry in entries:
        if entry.kind == KIND_RECIPE and entry.recipe_id in recipes:
            recipe = recipes[entry.recipe_id]
            # A recipe cooked ahead counts where it is cooked, with all its portions
            found.take(_recipe_sum(recipe), Fraction(entry.servings or recipe.servings, recipe.servings))
        elif entry.kind == KIND_PRODUCT and entry.product is not None and entry.amount is not None:
            found.add(*of_amount(entry.product, entry.amount, entry.unit))
    return {
        **found.read(),
        "currency": ctx.group.currency,
        "budget_cents": ctx.group.weekly_budget_cents,
        "priced": has_prices(ctx),
    }


def has_prices(ctx: GroupContext) -> bool:
    """Whether the household has said what anything costs: without, costs are not mentioned at all."""
    known = select(Product.id).where(Product.group_id == ctx.group.id, Product.price_cents.is_not(None)).limit(1)
    return ctx.db.scalar(known) is not None


def of_list(ctx: GroupContext) -> dict:
    """What each open line of the shopping list will cost, where that can be told. A line without an
    amount counts as what was bought last time."""
    items = ctx.db.scalars(
        select(ShoppingItem)
        .where(ShoppingItem.group_id == ctx.group.id, ShoppingItem.checked.is_(False))
        .options(selectinload(ShoppingItem.product), selectinload(ShoppingItem.unit))
        .order_by(ShoppingItem.id)
    )
    found = []
    for item in items:
        product = item.product
        if item.amount is None:
            value = Fraction(product.price_cents) if unit_price(product) is not None else None
        else:
            value, _, _ = of_amount(product, item.amount, item.unit)
        if value is not None:
            found.append({"item_id": item.id, "cents": cents(value)})
    return {"currency": ctx.group.currency, "items": found}
