"""What a portion of a recipe holds: energy, protein, fat, carbohydrate, fibre and salt.

Estimated from the ingredients, never typed in: each product is a food of the food composition
table (app.services.nutrition_data), each line of the recipe is turned into grams, and the sum
is divided by the portions. What cannot be counted is left out and named, so the sum never
looks more complete than it is.

Which food a product is: what the household chose for it (``Product.nutrition_set``), else what
its name says, when the name is a sure one. A household can also say that a product counts as
nothing (a spice) or that it has no values.

How a line becomes grams, in this order:

1. A weight is taken as it is (g, kg, oz).
2. What the household said about the product: its own conversions (one pack of butter is 250 g).
3. What a piece, a bunch or a clove of the food typically weighs (the list of names).
4. A volume, by the food's density (a tablespoon of oil).

Steps 3 and 4 are typical values, and so is a food taken from the name: the result then says
that it is estimated. Sums are floating point on purpose; nothing here is booked anywhere.
"""

from dataclasses import dataclass
from fractions import Fraction

from fastapi import status
from sqlalchemy import select

from app.errors import AppError
from app.models.product import KIND_MASS, KIND_VOLUME, Product, Unit
from app.models.recipe import Recipe
from app.services import nutrition_data, units
from app.services.access import GroupContext
from app.services.nutrition_data import FIELDS, NOTHING, Food, Known

# A pinch of anything, in grams
PINCH_GRAMS = 0.4
PIECE = "piece"
PINCH = "pinch"

# How a line of a recipe went into the sum
COUNTED = "counted"
# The product counts as nothing (water, a spice)
NONE = "nothing"
# Salt and pepper without an amount: seasoned to taste, not in the sum and not missed
TO_TASTE = "to_taste"
# Left out: the product has no food, the line no amount, or nobody knows what the unit weighs
NO_FOOD = "no_food"
NO_AMOUNT = "no_amount"
NO_WEIGHT = "no_weight"


@dataclass(frozen=True)
class Chosen:
    """The food a product is: ``food`` (or nothing, or none), and whether the name decided."""

    food: Food | None
    nothing: bool
    from_name: bool
    known: Known | None


def chosen(product: Product) -> Chosen:
    entry = nutrition_data.known(product.name)
    if product.nutrition_set:
        code = product.nutrition_code
        return Chosen(nutrition_data.food(code), code == NOTHING, False, entry)
    if entry is None:
        return Chosen(None, False, True, None)
    return Chosen(nutrition_data.food(entry.code), entry.code == NOTHING, True, entry)


def product_fields(product: Product, language: str) -> dict:
    """What a product says about its food, for lists of products."""
    found = chosen(product)
    return {
        "code": found.food.code if found.food else None,
        "name": found.food.name(language) if found.food else None,
        "kcal": round(found.food.values[0]) if found.food else None,
        "nothing": found.nothing,
        "set": product.nutrition_set,
    }


def food_read(item: Food, language: str) -> dict:
    return {"code": item.code, "name": item.name(language), **dict(zip(FIELDS, item.values, strict=True))}


def search(ctx: GroupContext, query: str) -> list[dict]:
    return [food_read(item, ctx.group.language) for item in nutrition_data.search(query, ctx.group.language)]


def choose(ctx: GroupContext, product: Product, choice: str, code: str | None = None) -> dict:
    """The household says which food a product is; "auto" hands it back to the name."""
    if choice == "food":
        if nutrition_data.food(code) is None:
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "food_unknown", "No such food in the table")
        product.nutrition_code, product.nutrition_set = code, True
    elif choice == "nothing":
        product.nutrition_code, product.nutrition_set = NOTHING, True
    elif choice == "none":
        product.nutrition_code, product.nutrition_set = None, True
    else:
        product.nutrition_code, product.nutrition_set = None, False
    ctx.db.flush()
    return product_fields(product, ctx.group.language)


def mass_unit(ctx: GroupContext) -> Unit | None:
    """A weight unit of the household to convert into: grams when it has them."""
    found = list(ctx.db.scalars(select(Unit).where(Unit.group_id == ctx.group.id, Unit.kind == KIND_MASS)))
    found = [unit for unit in found if unit.factor]
    return next((unit for unit in found if unit.key == "g"), found[0] if found else None)


def grams_of(
    product: Product, amount: Fraction, unit: Unit | None, found: Chosen, weighs: Unit | None
) -> tuple[float | None, bool]:
    """The weight of ``amount`` ``unit`` of a product in grams, and whether it is a typical value."""
    if unit is not None and unit.kind == KIND_MASS and unit.factor:
        return float(amount * unit.factor), False
    if weighs is not None and (own := units.convert(product, amount, unit, weighs)) is not None:
        return float(own * weighs.factor), False
    key = PIECE if unit is None else unit.key
    # Typical weights belong to the name: only while the product is still the food its name says
    entry = found.known
    if entry is not None and found.food is not None and entry.code == found.food.code and key in entry.weights:
        return float(amount) * entry.weights[key], True
    if key == PINCH:
        return float(amount) * PINCH_GRAMS, True
    if unit is not None and unit.kind == KIND_VOLUME and unit.factor and found.food is not None:
        if (density := nutrition_data.density(found.food.code)) is not None:
            return float(amount * unit.factor) * density, True
    return None, False


def _rounded(values: list[float]) -> dict:
    return {
        field: round(value) if field == "kcal" else round(value, 1) for field, value in zip(FIELDS, values, strict=True)
    }


def of_recipe(ctx: GroupContext, recipe: Recipe) -> dict:
    """The values of one portion, with how each ingredient went into them."""
    language = ctx.group.language
    weighs = mass_unit(ctx)
    total = [0.0] * len(FIELDS)
    lines = []
    counted = of = 0
    estimated = False
    for ingredient in recipe.ingredients:
        product = ingredient.product
        found = chosen(product)
        line = {
            "ingredient_id": ingredient.id,
            "product": product.name,
            "product_id": product.id,
            "food": found.food.name(language) if found.food else None,
            "grams": None,
            "kcal": None,
            "estimated": False,
        }
        if found.nothing:
            state = NONE
        elif found.food is None:
            state = NO_FOOD
        elif ingredient.amount is None:
            state = TO_TASTE if found.known is not None and found.known.to_taste else NO_AMOUNT
        else:
            grams, typical = grams_of(product, ingredient.amount, ingredient.unit, found, weighs)
            if grams is None:
                state = NO_WEIGHT
            else:
                state = COUNTED
                for index, value in enumerate(found.food.values):
                    total[index] += value * grams / 100
                line["grams"] = round(grams, 1)
                line["kcal"] = round(found.food.values[0] * grams / 100)
                line["estimated"] = typical or found.from_name
                estimated = estimated or line["estimated"]
        if state != TO_TASTE:
            of += 1
            counted += state in (COUNTED, NONE)
        lines.append(line | {"state": state})
    servings = recipe.servings
    weighed = any(line["state"] == COUNTED for line in lines)
    return {
        "servings": servings,
        "per_serving": _rounded([value / servings for value in total]) if weighed else None,
        "counted": counted,
        "of": of,
        "estimated": estimated,
        "lines": lines,
    }
