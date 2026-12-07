"""Stores and what is bought regularly."""

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.kitchen import Amount, ProductRef, UnitRead
from app.services.ingredient_parser import clean


class StoreWrite(BaseModel):
    name: str = Field(min_length=1, max_length=60)

    @field_validator("name")
    @classmethod
    def _name(cls, value: str) -> str:
        if not (value := clean(value)):
            raise ValueError("empty")
        return value


class StoreAisleItem(BaseModel):
    aisle_id: int
    # The store does not have this aisle: what belongs there stands apart on the list
    hidden: bool = False


class StoreAisles(BaseModel):
    """Every aisle of the household once, in the order of the way through the store."""

    aisles: list[StoreAisleItem] = Field(max_length=200)


class StoreRead(BaseModel):
    id: int
    name: str
    aisles: list[StoreAisleItem]


class StapleCreate(BaseModel):
    """A typed line (``text``, which also goes on the list now), a line of the shopping list
    (``item_id``), or both: that line as it is being rewritten."""

    text: str | None = Field(default=None, min_length=1, max_length=300)
    item_id: int | None = None
    # Weekly, every two weeks, every four weeks ("monthly" would not be the same weekday each time)
    every_days: Literal[7, 14, 28]

    @model_validator(mode="after")
    def _one_of(self):
        if self.text is None and self.item_id is None:
            raise ValueError("text or item_id")
        return self


class StapleUpdate(BaseModel):
    every_days: Literal[7, 14, 28] | None = None
    paused: bool | None = None


class StapleRead(BaseModel):
    id: int
    product: ProductRef
    amount: Amount | None
    unit: UnitRead | None
    note: str | None
    every_days: int
    # The day it goes on the list next
    next_on: date
    paused: bool
