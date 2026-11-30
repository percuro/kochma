"""Column types of this app."""

from fractions import Fraction

from sqlalchemy import String
from sqlalchemy.types import TypeDecorator


class Quantity(TypeDecorator):
    """An exact amount, stored as text: "200", "3/2", "1/3".

    Amounts are fractions, never floats: a third of a pack three times is exactly one pack, and
    1/3 cup scaled from four to six portions is exactly 1/2. SQLite has no exact number type of
    its own, so sums are made in Python.
    """

    impl = String(40)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        return None if value is None else str(Fraction(value))

    def process_result_value(self, value, dialect):
        return None if value is None else Fraction(value)
