"""Amounts as exact fractions: reading what people type, and what the API sends and takes."""

import re
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from typing import Annotated

from pydantic import BeforeValidator, PlainSerializer, WithJsonSchema

MAX_AMOUNT = 1_000_000
# Finer than anything a kitchen measures; keeps what is stored short
MAX_DENOMINATOR = 10_000

_FRACTION = re.compile(r"^(\d{1,7})\s*/\s*(\d{1,5})$")
_MIXED = re.compile(r"^(\d{1,7})\s+(\d{1,5})\s*/\s*(\d{1,5})$")
_DECIMAL = re.compile(r"^\d{1,7}(?:[.,]\d{1,6})?$")


def limited(value: Fraction) -> Fraction:
    """The amount with a denominator the app keeps (sums of unlike fractions can grow beyond it)."""
    return value if value.denominator <= MAX_DENOMINATOR else value.limit_denominator(MAX_DENOMINATOR)


def parse_amount(text: str) -> Fraction | None:
    """ "200", "1,5", "1.5", "1/2", "1 1/2" as a fraction above zero; None if it is none of these."""
    text = text.strip()
    try:
        if match := _MIXED.match(text):
            whole, numerator, denominator = (int(part) for part in match.groups())
            value = whole + Fraction(numerator, denominator)
        elif match := _FRACTION.match(text):
            value = Fraction(int(match.group(1)), int(match.group(2)))
        elif _DECIMAL.match(text):
            value = Fraction(Decimal(text.replace(",", ".")))
        else:
            return None
    except (ZeroDivisionError, InvalidOperation):
        return None
    if not 0 < value <= MAX_AMOUNT:
        return None
    return limited(value)


def _validate(value) -> Fraction:
    if isinstance(value, Fraction):
        return value
    if isinstance(value, bool):
        raise ValueError("not an amount")
    if isinstance(value, (int, float)):
        value = repr(value)
    if isinstance(value, str) and (amount := parse_amount(value)) is not None:
        return amount
    raise ValueError("not an amount above zero, e.g. 200, 1.5 or 1/2")


# In the API an amount is a string: "200", "3/2", "1/3"
Amount = Annotated[
    Fraction,
    BeforeValidator(_validate),
    PlainSerializer(str, return_type=str),
    WithJsonSchema({"type": "string", "examples": ["200", "3/2"]}),
]
