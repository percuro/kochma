"""Converting amounts between units, exactly.

Mass units convert among themselves by their factor to grams, volume units by theirs to
millilitres. Everything else depends on the product: what a pack of butter weighs, what a
tablespoon of flour weighs, what a litre of milk weighs. Those are the product's own units
(ProductUnit: one unit is this much of the product's stock unit).

An amount without a unit ("2 eggs") counts pieces, the same as the unit "piece".
"""

from fractions import Fraction

from app.models.product import KIND_COUNT, Product, Unit
from app.services.quantity import limited

PIECE = "piece"


def _node(unit: Unit | None) -> int | None:
    """What a unit stands for when units are compared: no unit and "piece" are the same."""
    return None if unit is None or unit.key == PIECE else unit.id


def same(a: Unit | None, b: Unit | None) -> bool:
    return _node(a) == _node(b)


def _fixed(amount: Fraction, from_unit: Unit | None, to_unit: Unit | None) -> Fraction | None:
    """Within mass or within volume, by the units' own factors."""
    if from_unit is None or to_unit is None or from_unit.kind != to_unit.kind or from_unit.kind == KIND_COUNT:
        return None
    if not from_unit.factor or not to_unit.factor:
        return None
    return amount * from_unit.factor / to_unit.factor


def _direct(amount: Fraction, from_unit: Unit | None, to_unit: Unit | None) -> Fraction | None:
    if same(from_unit, to_unit):
        return amount
    return _fixed(amount, from_unit, to_unit)


def in_stock_unit(product: Product, amount: Fraction, unit: Unit | None) -> Fraction | None:
    """``amount`` of ``unit`` in the product's stock unit; None if the household has not said how."""
    if (value := _direct(amount, unit, product.stock_unit)) is not None:
        return value
    for own in product.units:
        # 1 own.unit = own.amount stock units
        if (in_own := _direct(amount, unit, own.unit)) is not None:
            return in_own * own.amount
    return None


def convert(product: Product | None, amount: Fraction, from_unit: Unit | None, to_unit: Unit | None) -> Fraction | None:
    """``amount`` of ``from_unit`` in ``to_unit``, exactly; None if there is no way to tell."""
    if (value := _direct(amount, from_unit, to_unit)) is not None:
        return limited(value)
    if product is None:
        return None
    given = in_stock_unit(product, amount, from_unit)
    one = in_stock_unit(product, Fraction(1), to_unit)
    if given is None or not one:
        return None
    return limited(given / one)
