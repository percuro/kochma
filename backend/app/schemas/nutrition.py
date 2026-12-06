"""Nutrition values: foods of the food composition table, the food of a product, a recipe's portion."""

from typing import Literal

from pydantic import BaseModel, Field


class Nutrients(BaseModel):
    """Energy in kcal, the rest in grams."""

    kcal: float
    protein: float
    fat: float
    saturated: float
    carbs: float
    sugar: float
    fibre: float
    salt: float


class FoodRead(Nutrients):
    """A food of the table, per 100 g of its edible part; the name in the household's language."""

    code: str
    name: str


class ProductNutrition(BaseModel):
    """The food a product is. ``set``: chosen by the household, else taken from the product's name."""

    code: str | None = None
    name: str | None = None
    # Per 100 g
    kcal: int | None = None
    # Counts as nothing (water, a spice)
    nothing: bool = False
    set: bool = False


class ProductNutritionWrite(BaseModel):
    """food: the food ``code``; nothing: counts as nothing; none: has no values; auto: from the name again."""

    choice: Literal["food", "nothing", "none", "auto"]
    code: str | None = Field(default=None, max_length=8)


class NutritionLine(BaseModel):
    ingredient_id: int
    product_id: int
    product: str
    # counted, nothing, to_taste, or why it was left out: no_food, no_amount, no_weight
    state: Literal["counted", "nothing", "to_taste", "no_food", "no_amount", "no_weight"]
    food: str | None = None
    grams: float | None = None
    kcal: int | None = None
    # The food comes from the name, or the weight is a typical one
    estimated: bool = False


class RecipeNutrition(BaseModel):
    servings: int
    # None when no ingredient could be counted
    per_serving: Nutrients | None
    # Of the ingredients that have an amount to count, how many went into the sum
    counted: int
    of: int
    estimated: bool
    lines: list[NutritionLine]
