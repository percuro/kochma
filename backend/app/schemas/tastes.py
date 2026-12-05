"""Who eats with a household and what they avoid, as the API sends and takes it."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.services.ingredient_parser import clean

Level = Literal["dislike", "allergy"]


class FoodGroupRead(BaseModel):
    key: str
    # In the household's language; the app names them in the reader's own
    name: str
    # One of the 14 allergens that must be declared in the EU
    allergen: bool
    # Avoiding this one avoids these too ("meat": pork, beef …)
    parts: list[str]


class DislikeRead(BaseModel):
    product_id: int | None
    food_group: str | None
    name: str
    level: Level


class EaterRead(BaseModel):
    id: int
    name: str
    # A member of the household (named after the account); else a person without a login
    member: bool
    # The account asking
    me: bool
    dislikes: list[DislikeRead]


class PersonWrite(BaseModel):
    name: str = Field(min_length=1, max_length=60)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        if not (value := clean(value)):
            raise ValueError("empty")
        return value


class DislikeWrite(BaseModel):
    """A product (by id, or by name: a new name becomes a product) or a food group, one of them."""

    product_id: int | None = None
    product_name: str | None = Field(default=None, max_length=120)
    food_group: str | None = Field(default=None, max_length=24)
    level: Level = "dislike"


class DislikesWrite(BaseModel):
    items: list[DislikeWrite] = Field(max_length=200)


class ProductGroupsWrite(BaseModel):
    """The product's food groups; None goes back to what its name suggests."""

    food_groups: list[str] | None = Field(max_length=40)


class TasteDetail(BaseModel):
    """Why a product of a recipe is avoided: the avoided food groups it counts as, the avoided products it is."""

    product_id: int
    name: str
    groups: list[str]
    products: list[str]


class TasteConflict(BaseModel):
    """Someone a recipe does not suit, and why."""

    eater_id: int
    name: str
    level: Level
    # The recipe's products they avoid; empty in lists of recipes
    items: list[str]
    # The same products with the reason; empty in lists of recipes
    details: list[TasteDetail] = []
