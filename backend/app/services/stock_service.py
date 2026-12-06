"""The pantry: what a household has, where, and until when.

Every change goes through a booking that writes the journal (StockLog). What a person does at
once (cooking a recipe, putting the shopping away) is one batch and is undone as one. Amounts
are kept exactly, in the product's stock unit (app.services.units).

Bookings may arrive late, from a device that was offline: buying and using are changes that add
up in any order, so they are never refused for having been made on an older state. Using more
than is there books what is there and says how much was missing. Only a count (the stocktaking)
states an absolute amount; it carries the product's stock version and is refused when someone
booked in between (409 changed_elsewhere), like a changed line of the shopping list.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta
from fractions import Fraction
from functools import cached_property

from fastapi import status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import selectinload

from app.errors import AppError
from app.models.product import KIND_COUNT, KIND_MASS, KIND_VOLUME, Location, Product, ProductUnit, Unit
from app.models.recipe import Recipe
from app.models.shopping import ShoppingItem
from app.models.stock import CONSUME, CORRECT, MOVE, OPEN, PURCHASE, SPOILED, StockEntry, StockLog
from app.models.user import User
from app.services import cost_service, idempotency, product_picture, shopping_service, unit_catalog, units
from app.services.access import GroupContext
from app.services.auth_service import utcnow
from app.services.catalog_service import Kitchen, get_product, unit_read
from app.services.ingredient_parser import clean
from app.services.quantity import limited

# "Runs out soon": within this many days, and everything already past its date
SOON_DAYS = 3
IDEMPOTENCY_KIND = "stock"


# ---------- Reading ----------


def _entries(ctx: GroupContext, product_ids: Iterable[int] | None = None) -> list[StockEntry]:
    query = select(StockEntry).where(StockEntry.group_id == ctx.group.id)
    if product_ids is not None:
        query = query.where(StockEntry.product_id.in_(list(product_ids)))
    return list(ctx.db.scalars(query.order_by(StockEntry.id)))


def _fifo(entries: Iterable[StockEntry]) -> list[StockEntry]:
    """The order things are used in: opened first, then the earliest date, then the oldest."""
    return sorted(
        entries,
        key=lambda entry: (
            entry.opened_on is None,
            entry.best_before is None,
            entry.best_before or date.max,
            entry.id or 0,
        ),
    )


def _total(entries: Iterable[StockEntry]) -> Fraction:
    return sum((entry.amount or Fraction(0) for entry in entries), Fraction(0))


@dataclass
class Holding:
    """What a household has of one product: read once for a page, not changed afterwards."""

    product: Product
    entries: list[StockEntry] = field(default_factory=list)

    @cached_property
    def total(self) -> Fraction:
        # Asked once per ingredient of every recipe ("what can I cook?"): added up once
        return _total(self.entries)

    @property
    def present(self) -> bool:
        return bool(self.entries)


def holdings(ctx: GroupContext, product_ids: Iterable[int] | None = None) -> dict[int, Holding]:
    """Product id -> what is there, for every product the pantry keeps count of (or only these)."""
    query = (
        select(Product)
        .where(Product.group_id == ctx.group.id)
        .options(selectinload(Product.stock_unit), selectinload(Product.units).selectinload(ProductUnit.unit))
    )
    if product_ids is not None:
        product_ids = list(product_ids)
        query = query.where(Product.id.in_(product_ids))
    found = {product.id: Holding(product) for product in ctx.db.scalars(query)}
    for entry in _entries(ctx, product_ids):
        found[entry.product_id].entries.append(entry)
    return found


def _entry_read(entry: StockEntry) -> dict:
    return {
        "id": entry.id,
        "location_id": entry.location_id,
        "amount": entry.amount,
        "best_before": entry.best_before,
        "opened_on": entry.opened_on,
        "frozen_on": entry.frozen_on,
        "created_at": entry.created_at,
    }


def product_stock_read(holding: Holding) -> dict:
    product = holding.product
    entries = _fifo(holding.entries)
    bought = sum((entry.bought_amount or Fraction(0) for entry in entries), Fraction(0))
    total = holding.total
    return {
        "product": {"id": product.id, "name": product.name},
        "tracked": product.tracked,
        "presence_only": product.presence_only,
        # Leftovers of a recipe, counted in portions
        "leftovers": product.leftover_recipe_id is not None,
        "unit": unit_read(product.stock_unit),
        "total": None if product.presence_only else total,
        "present": holding.present,
        "bought": bought or None,
        "min_amount": product.min_amount,
        "low": _low(product, holding),
        "location_id": product.location_id,
        "shelf_days": product.shelf_days,
        "units": [{"unit": unit_read(own.unit), "amount": own.amount} for own in product.units],
        "version": product.stock_version,
        "entries": [_entry_read(entry) for entry in entries],
        # The last price: ``cents`` for ``amount`` of the stock unit
        "price": cost_service.price_read(product),
        "picture": product_picture.read(product),
    }


def _low(product: Product, holding: Holding) -> bool:
    if product.min_amount is None:
        return False
    if product.presence_only:
        return not holding.present
    return holding.total < product.min_amount


def _shown(holding: Holding) -> bool:
    """On the pantry page: what is there, and what is counted but used up (leftovers only while there)."""
    if holding.product.leftover_recipe_id is not None:
        return bool(holding.entries)
    return bool(holding.entries) or holding.product.tracked is True


def expiring(found: Iterable[Holding], today: date) -> list[dict]:
    """Entries that run out within SOON_DAYS or are past their date, the earliest first."""
    soon_until = today + timedelta(days=SOON_DAYS)
    return sorted(
        (
            {
                "product_id": entry.product_id,
                "name": holding.product.name,
                "entry_id": entry.id,
                "best_before": entry.best_before,
                "amount": entry.amount,
                "unit": unit_read(holding.product.stock_unit),
                "location_id": entry.location_id,
                "leftovers": holding.product.leftover_recipe_id is not None,
            }
            for holding in found
            for entry in holding.entries
            if entry.best_before is not None and entry.best_before <= soon_until
        ),
        key=lambda item: (item["best_before"], item["name"]),
    )


def pantry(ctx: GroupContext, today: date) -> dict:
    found = holdings(ctx)
    shown = sorted((h for h in found.values() if _shown(h)), key=lambda h: h.product.name_key)
    return {
        "locations": [location_read(location) for location in list_locations(ctx)],
        "products": [product_stock_read(holding) for holding in shown],
        "soon": expiring(shown, today),
    }


def product_stock(ctx: GroupContext, product_id: int) -> dict:
    product = get_product(ctx, product_id)
    return product_stock_read(Holding(product, _entries(ctx, [product.id])))


# ---------- Locations ----------


def location_read(location: Location) -> dict:
    return {"id": location.id, "name": location.name, "position": location.position, "frozen": location.frozen}


def list_locations(ctx: GroupContext) -> list[Location]:
    return list(
        ctx.db.scalars(
            select(Location).where(Location.group_id == ctx.group.id).order_by(Location.position, Location.id)
        )
    )


def get_location(ctx: GroupContext, location_id: int) -> Location:
    location = ctx.db.scalar(select(Location).where(Location.id == location_id, Location.group_id == ctx.group.id))
    if location is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "location_not_found", "Storage place not found")
    return location


def create_location(ctx: GroupContext, name: str, frozen: bool) -> dict:
    last = ctx.db.scalar(select(func.max(Location.position)).where(Location.group_id == ctx.group.id))
    location = Location(
        group_id=ctx.group.id, name=clean(name), frozen=frozen, position=(last if last is not None else -1) + 1
    )
    ctx.db.add(location)
    ctx.db.commit()
    return location_read(location)


def update_location(ctx: GroupContext, location_id: int, fields: dict) -> dict:
    location = get_location(ctx, location_id)
    if fields.get("name") is not None:
        location.name = clean(fields["name"])
    if fields.get("frozen") is not None:
        location.frozen = fields["frozen"]
    ctx.db.commit()
    return location_read(location)


def delete_location(ctx: GroupContext, location_id: int) -> None:
    """What was kept there stays in the pantry, without a place."""
    location = get_location(ctx, location_id)
    for model in (StockEntry, StockLog, Product):
        ctx.db.execute(update(model).where(model.location_id == location.id).values(location_id=None))
    ctx.db.delete(location)
    ctx.db.commit()


def order_locations(ctx: GroupContext, ids: list[int]) -> list[dict]:
    locations = {location.id: location for location in list_locations(ctx)}
    if sorted(ids) != sorted(locations):
        raise AppError(
            status.HTTP_409_CONFLICT,
            "locations_changed",
            "The storage places have changed in the meantime; load them again",
        )
    for position, location_id in enumerate(ids):
        locations[location_id].position = position
    ctx.db.commit()
    return [location_read(location) for location in list_locations(ctx)]


# ---------- Bookings ----------


def _unit_unknown(product: Product, unit: Unit | None) -> AppError:
    return AppError(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "unit_unknown",
        "How much of the product's stock unit is this unit?",
        product_id=product.id,
        product=product.name,
        unit_id=unit.id if unit else None,
        unit=unit.name if unit else None,
        stock_unit=product.stock_unit.name if product.stock_unit else None,
    )


class Booking:
    """One batch of journal lines; the caller commits."""

    def __init__(self, ctx: GroupContext, recipe: Recipe | None = None):
        self.ctx = ctx
        self.recipe = recipe
        self.batch: int | None = None
        self.short: list[dict] = []
        self.touched: dict[int, Product] = {}

    def log(
        self,
        kind: str,
        product: Product,
        entry: StockEntry,
        change: Fraction | None = None,
        presence: int | None = None,
        shopping_item: ShoppingItem | None = None,
        price_cents: int | None = None,
    ) -> StockLog:
        """A journal line; it keeps the entry as it is now, so call it before changing the entry."""
        line = StockLog(
            group_id=self.ctx.group.id,
            batch=self.batch or 0,
            kind=kind,
            product_id=product.id,
            entry_id=entry.id,
            change=change,
            presence=presence,
            location_id=entry.location_id,
            best_before=entry.best_before,
            opened_on=entry.opened_on,
            frozen_on=entry.frozen_on,
            bought_amount=entry.bought_amount,
            price_cents=price_cents,
            recipe_id=self.recipe.id if self.recipe else None,
            shopping_item_id=shopping_item.id if shopping_item else None,
            user_id=self.ctx.user.id,
        )
        self.ctx.db.add(line)
        if self.batch is None:
            self.ctx.db.flush()
            self.batch = line.batch = line.id
        self.touched[product.id] = product
        return line

    def finish(self) -> None:
        """Count the change on every product it touched and put what fell below its minimum on the list."""
        self.ctx.db.flush()
        for product in self.touched.values():
            product.stock_version += 1
            _refill(self.ctx, product)

    def result(self) -> dict:
        return {"batch": self.batch, "short": self.short}


def _refill(ctx: GroupContext, product: Product) -> None:
    """Below its minimum, a product goes on the shopping list, once."""
    if product.min_amount is None:
        return
    holding = Holding(product, _entries(ctx, [product.id]))
    if not _low(product, holding):
        return
    listed = ctx.db.scalar(
        select(func.count())
        .select_from(ShoppingItem)
        .where(ShoppingItem.product_id == product.id, ShoppingItem.checked.is_(False))
    )
    if listed:
        return
    amount = None if product.presence_only else limited(product.min_amount - holding.total)
    shopping_service.add_line(ctx, product, amount, None if product.presence_only else product.stock_unit)


def _base_unit(ctx: GroupContext, unit: Unit | None) -> Unit | None:
    """The unit a product bought in ``unit`` is counted in: grams, millilitres, or the counting unit."""
    if unit is None or unit.kind == KIND_COUNT:
        return None if unit is None or unit.key == units.PIECE else unit
    key = {KIND_MASS: "g", KIND_VOLUME: "ml"}[unit.kind]
    return Kitchen(ctx).unit(key) or unit


def _has_stock_setup(ctx: GroupContext, product: Product) -> bool:
    """Whether the product's stock unit has been settled (by stock, a minimum or own units)."""
    if product.min_amount is not None or product.units or product.price_cents is not None:
        return True
    return bool(_entries(ctx, [product.id])) or bool(
        ctx.db.scalar(select(func.count()).select_from(StockLog).where(StockLog.product_id == product.id))
    )


def _in_stock_unit(
    ctx: GroupContext, product: Product, amount: Fraction, unit: Unit | None, per_unit: Fraction | None
) -> Fraction:
    """``amount`` of ``unit`` in the product's stock unit. ``per_unit`` is what the person answered to
    "how much is one ``unit``?"; it is kept as the product's own unit."""
    if (value := units.in_stock_unit(product, amount, unit)) is not None:
        return limited(value)
    if per_unit is not None and unit is not None:
        product.units.append(ProductUnit(group_id=ctx.group.id, unit=unit, amount=per_unit))
        ctx.db.flush()
        if (value := units.in_stock_unit(product, amount, unit)) is not None:
            return limited(value)
    raise _unit_unknown(product, unit)


def _stock(
    ctx: GroupContext,
    booking: Booking,
    product: Product,
    amount: Fraction | None,
    unit: Unit | None,
    today: date,
    location_id: int | None,
    best_before: date | None,
    per_unit: Fraction | None = None,
    shopping_item: ShoppingItem | None = None,
    price_cents: int | None = None,
) -> None:
    """Put something bought into the pantry. ``price_cents`` is what was paid for it: it stays with
    the booking and becomes the product's price."""
    product.tracked = True
    location = get_location(ctx, location_id) if location_id is not None else product.location
    if product.presence_only:
        if _entries(ctx, [product.id]):
            return
        entry = StockEntry(group_id=ctx.group.id, product=product, location=location)
        ctx.db.add(entry)
        ctx.db.flush()
        booking.log(PURCHASE, product, entry, presence=1, shopping_item=shopping_item, price_cents=price_cents)
        return
    if amount is None:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "amount_needed",
            "How much is it? (Or keep this product as there or not, without amounts.)",
            product_id=product.id,
            product=product.name,
        )
    if not _has_stock_setup(ctx, product):
        product.stock_unit = _base_unit(ctx, unit)
        ctx.db.flush()
    counted = _in_stock_unit(ctx, product, amount, unit, per_unit)
    if best_before is None and product.shelf_days is not None:
        best_before = today + timedelta(days=product.shelf_days)
    entry = StockEntry(
        group_id=ctx.group.id,
        product=product,
        location=location,
        amount=counted,
        bought_amount=counted,
        best_before=best_before,
        frozen_on=today if location is not None and location.frozen else None,
    )
    ctx.db.add(entry)
    ctx.db.flush()
    booking.log(PURCHASE, product, entry, change=counted, shopping_item=shopping_item, price_cents=price_cents)
    if price_cents is not None and counted > 0:
        product.price_cents, product.price_amount = price_cents, counted
    # What the household does once becomes the suggestion next time
    if product.location_id is None and location is not None:
        product.location = location
    if product.shelf_days is None and best_before is not None and best_before > today:
        product.shelf_days = (best_before - today).days


def _replay(ctx: GroupContext, key: str | None) -> dict | None:
    if (earlier := idempotency.previous(ctx, key, IDEMPOTENCY_KIND)) is not None:
        return {"batch": earlier, "short": [], "replayed": True}
    return None


def _done(ctx: GroupContext, booking: Booking, key: str | None) -> dict:
    if booking.batch is None:
        # Nothing to book (a product that is there or not, and is there)
        ctx.db.commit()
        return {"batch": None, "short": booking.short, "replayed": False}
    booking.finish()
    winner = idempotency.commit(ctx, key, IDEMPOTENCY_KIND, booking.batch)
    return {**booking.result(), "replayed": winner != booking.batch}


def purchase(
    ctx: GroupContext,
    today: date,
    *,
    text: str | None = None,
    product_id: int | None = None,
    amount: Fraction | None = None,
    unit_id: int | None = None,
    location_id: int | None = None,
    best_before: date | None = None,
    per_unit: Fraction | None = None,
    price_cents: int | None = None,
    key: str | None = None,
) -> dict:
    """Book something in: a typed line ("500 g Mehl") or a product with an amount."""
    if (earlier := _replay(ctx, key)) is not None:
        first = ctx.db.scalar(select(StockLog.product_id).where(StockLog.id == earlier["batch"]))
        return {**earlier, "product_id": first}
    kitchen = Kitchen(ctx)
    if text is not None:
        parsed = kitchen.parse(text)
        product, amount, unit = kitchen.product(parsed.name), parsed.amount, kitchen.unit(parsed.unit)
    else:
        product = get_product(ctx, product_id)
        unit = _unit_for(ctx, product, unit_id)
    booking = Booking(ctx)
    _stock(ctx, booking, product, amount, unit, today, location_id, best_before, per_unit, price_cents=price_cents)
    result = _done(ctx, booking, key)
    return {**result, "product_id": product.id}


def _unit_for(ctx: GroupContext, product: Product, unit_id: int | None, pieces: bool = False) -> Unit | None:
    """The unit an amount for ``product`` is given in: without one, its stock unit; None for pieces."""
    if pieces:
        return None
    return product.stock_unit if unit_id is None else _get_unit(ctx, unit_id)


def _get_unit(ctx: GroupContext, unit_id: int | None) -> Unit | None:
    if unit_id is None:
        return None
    unit = ctx.db.scalar(select(Unit).where(Unit.id == unit_id, Unit.group_id == ctx.group.id))
    if unit is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "unit_not_found", "Unit not found")
    return unit


def _get_entry(ctx: GroupContext, entry_id: int) -> StockEntry:
    entry = ctx.db.scalar(select(StockEntry).where(StockEntry.id == entry_id, StockEntry.group_id == ctx.group.id))
    if entry is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "entry_not_found", "This is no longer in the pantry")
    return entry


def _take(
    ctx: GroupContext,
    booking: Booking,
    product: Product,
    wanted: Fraction | None,
    entries: list[StockEntry],
    kind: str,
) -> Fraction:
    """Take ``wanted`` (None: all) from ``entries`` in their order; returns what was missing."""
    for entry in entries:
        if wanted is not None and wanted <= 0:
            break
        if product.presence_only or entry.amount is None:
            booking.log(kind, product, entry, presence=-1)
            ctx.db.delete(entry)
            continue
        taken = entry.amount if wanted is None else min(entry.amount, wanted)
        booking.log(kind, product, entry, change=-taken)
        entry.amount = limited(entry.amount - taken)
        if wanted is not None:
            wanted = limited(wanted - taken)
        if entry.amount <= 0:
            ctx.db.delete(entry)
    return wanted if wanted is not None and wanted > 0 and not product.presence_only else Fraction(0)


def _use(
    ctx: GroupContext,
    booking: Booking,
    product: Product,
    amount: Fraction | None,
    unit: Unit | None,
    kind: str,
    entry_id: int | None = None,
    per_unit: Fraction | None = None,
) -> None:
    if entry_id is not None:
        entry = _get_entry(ctx, entry_id)
        if entry.product_id != product.id:
            raise AppError(status.HTTP_404_NOT_FOUND, "entry_not_found", "This is no longer in the pantry")
        entries = [entry]
    else:
        entries = _fifo(_entries(ctx, [product.id]))
    wanted = None if amount is None or product.presence_only else _in_stock_unit(ctx, product, amount, unit, per_unit)
    missing = _take(ctx, booking, product, wanted, entries, kind)
    if missing > 0:
        booking.short.append(
            {"product_id": product.id, "name": product.name, "amount": missing, "unit": unit_read(product.stock_unit)}
        )


def consume(
    ctx: GroupContext,
    *,
    product_id: int,
    amount: Fraction | None = None,
    unit_id: int | None = None,
    entry_id: int | None = None,
    spoiled: bool = False,
    pieces: bool = False,
    per_unit: Fraction | None = None,
    key: str | None = None,
) -> dict:
    """Take something out: an amount (oldest first), a whole entry, or everything (``amount`` None)."""
    if (earlier := _replay(ctx, key)) is not None:
        return earlier
    product = get_product(ctx, product_id)
    booking = Booking(ctx)
    _use(
        ctx,
        booking,
        product,
        amount,
        _unit_for(ctx, product, unit_id, pieces),
        SPOILED if spoiled else CONSUME,
        entry_id,
        per_unit,
    )
    return _done(ctx, booking, key)


def update_entry(ctx: GroupContext, entry_id: int, fields: dict, today: date, key: str | None = None) -> dict:
    """Move an entry, change its date, mark it opened."""
    if (earlier := _replay(ctx, key)) is not None:
        return earlier
    entry = _get_entry(ctx, entry_id)
    product = entry.product
    booking = Booking(ctx)
    moved = "location_id" in fields and fields["location_id"] != entry.location_id
    redated = "best_before" in fields and fields["best_before"] != entry.best_before
    if moved or redated:
        booking.log(MOVE, product, entry)
        if moved:
            location = None if fields["location_id"] is None else get_location(ctx, fields["location_id"])
            entry.location = location
            entry.frozen_on = (entry.frozen_on or today) if location is not None and location.frozen else None
        if redated:
            entry.best_before = fields["best_before"]
    if fields.get("opened") is not None and fields["opened"] != (entry.opened_on is not None):
        booking.log(OPEN, product, entry)
        entry.opened_on = today if fields["opened"] else None
    return _done(ctx, booking, key)


def count(
    ctx: GroupContext,
    *,
    product_id: int,
    version: int,
    amount: Fraction | None = None,
    unit_id: int | None = None,
    present: bool | None = None,
    location_id: int | None = None,
    today: date,
    per_unit: Fraction | None = None,
    key: str | None = None,
) -> dict:
    """Stocktaking: this much is there (in one place, or everywhere). The difference is booked."""
    if (earlier := _replay(ctx, key)) is not None:
        return earlier
    product = get_product(ctx, product_id)
    if version != product.stock_version:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "changed_elsewhere",
            "Someone booked this product in the meantime",
            version=product.stock_version,
        )
    location = get_location(ctx, location_id) if location_id is not None else None
    entries = _entries(ctx, [product.id])
    if location is not None:
        entries = [entry for entry in entries if entry.location_id == location.id]
    booking = Booking(ctx)
    product.tracked = True
    if product.presence_only or present is not None:
        there = bool(present) if present is not None else amount is not None and amount > 0
        if there and not entries:
            entry = StockEntry(group_id=ctx.group.id, product=product, location=location or product.location)
            ctx.db.add(entry)
            ctx.db.flush()
            booking.log(CORRECT, product, entry, presence=1)
        elif not there:
            _take(ctx, booking, product, None, entries, CORRECT)
        return _done(ctx, booking, key)
    if amount is None:
        amount = Fraction(0)
    if not _has_stock_setup(ctx, product) and amount > 0:
        product.stock_unit = _base_unit(ctx, _get_unit(ctx, unit_id))
        ctx.db.flush()
    unit = _unit_for(ctx, product, unit_id)
    target = _in_stock_unit(ctx, product, amount, unit, per_unit) if amount > 0 else Fraction(0)
    difference = limited(target - _total(entries))
    if difference < 0:
        _take(ctx, booking, product, -difference, _fifo(entries), CORRECT)
    elif difference > 0:
        newest = max(entries, key=lambda entry: entry.id, default=None)
        if newest is None:
            place = location or product.location
            newest = StockEntry(
                group_id=ctx.group.id,
                product=product,
                location=place,
                amount=Fraction(0),
                frozen_on=today if place is not None and place.frozen else None,
            )
            ctx.db.add(newest)
            ctx.db.flush()
        booking.log(CORRECT, product, newest, change=difference)
        newest.amount = limited((newest.amount or 0) + difference)
    return _done(ctx, booking, key)


# ---------- From the shopping list, and from cooking ----------


@dataclass
class Stocked:
    item_id: int
    amount: Fraction | None = None
    unit_id: int | None = None
    # Keep the amount and unit of the line (amount None) unless the person changed them
    use_line: bool = True
    location_id: int | None = None
    best_before: date | None = None
    per_unit: Fraction | None = None
    # What was paid for the line
    price_cents: int | None = None
    # Not now, and: never ask again for this product
    skip: bool = False
    never: bool = False


def from_shopping(ctx: GroupContext, today: date, lines: list[Stocked], key: str | None = None) -> dict:
    """Put away what was bought: ticked lines of the shopping list go into the pantry."""
    if (earlier := _replay(ctx, key)) is not None:
        return earlier
    booking = Booking(ctx)
    for line in lines:
        item = shopping_service.get_item(ctx, line.item_id)
        if not item.checked or item.stocked_at is not None:
            continue
        if line.never:
            item.product.tracked = False
        if line.skip or line.never:
            item.stocked_at = utcnow()
            continue
        if line.use_line:
            amount, unit = item.amount, item.unit
        else:
            amount, unit = line.amount, _get_unit(ctx, line.unit_id)
        try:
            _stock(
                ctx,
                booking,
                item.product,
                amount,
                unit,
                today,
                line.location_id,
                line.best_before,
                line.per_unit,
                shopping_item=item,
                price_cents=line.price_cents,
            )
        except AppError as error:
            error.detail["params"]["item_id"] = item.id
            raise
        item.stocked_at = utcnow()
    return _done(ctx, booking, key)


def to_put_away(ctx: GroupContext) -> list[int]:
    """Ticked lines whose product the pantry may keep count of and that are not put away yet."""
    rows = ctx.db.execute(
        select(ShoppingItem.id)
        .join(Product, Product.id == ShoppingItem.product_id)
        .where(
            ShoppingItem.group_id == ctx.group.id,
            ShoppingItem.checked.is_(True),
            ShoppingItem.stocked_at.is_(None),
            Product.tracked.is_not(False),
        )
        .order_by(ShoppingItem.id)
    )
    return [row[0] for row in rows]


@dataclass
class IngredientState:
    # The ingredient's amount for the portions asked for, in its own unit
    amount: Fraction | None
    # The same in the product's stock unit; None where it cannot be told
    needed: Fraction | None
    # enough / short / missing, or unknown when the unit cannot be converted
    state: str


def ingredient_state(holding: Holding, ingredient, factor: Fraction) -> IngredientState:
    """Whether the pantry has enough of one ingredient, scaled by ``factor`` (portions wanted / the recipe's)."""
    product = holding.product
    amount = None if ingredient.amount is None else limited(ingredient.amount * factor)
    needed = None
    if amount is not None and not product.presence_only:
        needed = units.in_stock_unit(product, amount, ingredient.unit)
        needed = None if needed is None else limited(needed)
    if product.presence_only or amount is None or not holding.present:
        state = "enough" if holding.present else "missing"
    elif needed is None:
        state = "unknown"
    elif holding.total >= needed:
        state = "enough"
    else:
        state = "short" if holding.total > 0 else "missing"
    return IngredientState(amount, needed, state)


def suggest_consumption(ctx: GroupContext, recipe: Recipe, servings: int) -> list[dict]:
    """What cooking ``recipe`` for ``servings`` takes from the pantry, per ingredient the pantry keeps."""
    factor = Fraction(servings, recipe.servings)
    found = holdings(ctx, {ingredient.product_id for ingredient in recipe.ingredients})
    suggestions = []
    for ingredient in recipe.ingredients:
        holding = found.get(ingredient.product_id)
        if holding is None or holding.product.tracked is not True:
            continue
        product = holding.product
        judged = ingredient_state(holding, ingredient, factor)
        amount, needed, state = judged.amount, judged.needed, judged.state
        suggestions.append(
            {
                "ingredient_id": ingredient.id,
                "product": {"id": product.id, "name": product.name},
                "presence_only": product.presence_only,
                "amount": amount,
                "unit": unit_read(ingredient.unit),
                "stock_amount": needed,
                "stock_unit": unit_read(product.stock_unit),
                "available": None if product.presence_only else holding.total,
                "present": holding.present,
                "state": state,
            }
        )
    return suggestions


@dataclass
class Used:
    product_id: int
    # None = all of it (a product without amounts: used up)
    amount: Fraction | None = None
    unit_id: int | None = None
    pieces: bool = False
    per_unit: Fraction | None = None


@dataclass
class Leftovers:
    servings: int
    best_before: date | None = None
    location_id: int | None = None
    # Of ``servings``, how many go into the freezer (meal prep); the rest where leftovers go
    freeze: int = 0


def cooked(
    ctx: GroupContext, recipe: Recipe, used: list[Used], leftovers: Leftovers | None = None, today: date | None = None
) -> dict:
    """Book what cooking took, and what was left over, as one batch that names the recipe. The caller commits."""
    booking = Booking(ctx, recipe)
    for item in used:
        product = get_product(ctx, item.product_id)
        unit = _unit_for(ctx, product, item.unit_id, item.pieces)
        _use(ctx, booking, product, item.amount, unit, CONSUME, per_unit=item.per_unit)
    if leftovers is not None and leftovers.servings > 0 and today is not None:
        product = leftover_product(ctx, recipe)
        freezer = next((place for place in list_locations(ctx) if place.frozen), None) if leftovers.freeze else None
        frozen = min(leftovers.freeze, leftovers.servings) if freezer is not None else 0
        if leftovers.servings > frozen:
            portions = Fraction(leftovers.servings - frozen)
            _stock(ctx, booking, product, portions, None, today, leftovers.location_id, leftovers.best_before)
        if frozen:
            keeps = today + timedelta(days=FROZEN_LEFTOVER_DAYS)
            _stock(ctx, booking, product, Fraction(frozen), None, today, freezer.id, keeps)
    if booking.batch is not None:
        booking.finish()
    return booking.result()


# ---------- Leftovers ----------

# How long leftovers keep when the household has not said otherwise
LEFTOVER_DAYS = 3
# How long cooked food keeps in the freezer
FROZEN_LEFTOVER_DAYS = 90


def _leftover_name(ctx: GroupContext, recipe: Recipe) -> str:
    language = ctx.group.language if ctx.group.language in unit_catalog.LEFTOVERS else "en"
    return clean(unit_catalog.LEFTOVERS[language].format(title=recipe.title))[:120]


# Starts the name key of leftovers: a control character no typed name can have
LEFTOVER_MARK = "\x1f"


def leftover_key(recipe_id: int) -> str:
    """The name key of a recipe's leftovers: never found for a typed line, never in its way."""
    return f"{LEFTOVER_MARK}leftovers {recipe_id}"


def leftover_product(ctx: GroupContext, recipe: Recipe) -> Product:
    """The product that holds the recipe's leftovers, counted in portions; made on first use."""
    product = ctx.db.scalar(
        select(Product).where(Product.group_id == ctx.group.id, Product.leftover_recipe_id == recipe.id)
    )
    if product is None:
        place = next((location for location in list_locations(ctx) if not location.frozen), None)
        product = Product(
            group_id=ctx.group.id,
            name=_leftover_name(ctx, recipe),
            name_key=leftover_key(recipe.id),
            leftover_recipe_id=recipe.id,
            tracked=True,
            shelf_days=LEFTOVER_DAYS,
            location=place,
        )
        ctx.db.add(product)
        ctx.db.flush()
    else:
        product.name = _leftover_name(ctx, recipe)
    return product


def rename_leftovers(ctx: GroupContext, recipe: Recipe) -> None:
    """After a recipe got a new title, its leftovers are called after it."""
    product = ctx.db.scalar(
        select(Product).where(Product.group_id == ctx.group.id, Product.leftover_recipe_id == recipe.id)
    )
    if product is not None:
        product.name = _leftover_name(ctx, recipe)


def eat_leftovers(ctx: GroupContext, product: Product, servings: int | None) -> dict:
    """Leftovers were eaten: take ``servings`` portions (None: all), as their own batch. The caller commits."""
    booking = Booking(ctx)
    wanted = None if servings is None else Fraction(servings)
    missing = _take(ctx, booking, product, wanted, _fifo(_entries(ctx, [product.id])), CONSUME)
    if missing > 0:
        booking.short.append({"product_id": product.id, "name": product.name, "amount": missing, "unit": None})
    if booking.batch is not None:
        booking.finish()
    return booking.result()


def eat_product(ctx: GroupContext, product: Product, amount: Fraction | None, unit: Unit | None) -> dict:
    """Something planned from the pantry was eaten as it is (an apple, a yoghurt): take ``amount``
    of ``unit`` (None: pieces), oldest first, as its own batch. Nothing is taken without an amount,
    for a product that is only there or not (salt), or when the unit cannot be converted. The
    caller commits."""
    booking = Booking(ctx)
    wanted = None
    if amount is not None and product.tracked is not False and not product.presence_only:
        wanted = units.in_stock_unit(product, amount, unit)
    if wanted is not None:
        missing = _take(ctx, booking, product, limited(wanted), _fifo(_entries(ctx, [product.id])), CONSUME)
        if missing > 0:
            short = {"product_id": product.id, "name": product.name, "amount": missing}
            booking.short.append({**short, "unit": unit_read(product.stock_unit)})
    if booking.batch is not None:
        booking.finish()
    return booking.result()


def coverage(ctx: GroupContext, product_ids: Iterable[int] | None = None) -> dict[int, Holding]:
    """Product id -> what is there, for the marks next to a recipe's ingredients."""
    found = holdings(ctx, product_ids)
    return {product_id: holding for product_id, holding in found.items() if holding.product.tracked is True}


def ingredient_stock(holding: Holding | None, ingredient) -> dict | None:
    """What is there of an ingredient's product, in the ingredient's unit where that can be told."""
    if holding is None:
        return None
    product = holding.product
    available = None
    if not product.presence_only:
        available = units.convert(product, holding.total, product.stock_unit, ingredient.unit)
    return {"present": holding.present, "available": available, "presence_only": product.presence_only}


# ---------- Journal ----------


def _line_read(line: StockLog, names: dict[int, str]) -> dict:
    return {
        "id": line.id,
        "batch": line.batch,
        "kind": line.kind,
        "product": {"id": line.product_id, "name": line.product.name},
        "change": line.change,
        "presence": line.presence,
        "price_cents": line.price_cents,
        "recipe_id": line.recipe_id,
        "user": names.get(line.user_id),
        "created_at": line.created_at,
        "undone": line.undone_at is not None,
    }


def journal(ctx: GroupContext, product_id: int | None, before: int | None, limit: int = 50) -> dict:
    """The newest lines first; ``before`` continues an earlier page."""
    query = select(StockLog).where(StockLog.group_id == ctx.group.id).options(selectinload(StockLog.product))
    if product_id is not None:
        query = query.where(StockLog.product_id == get_product(ctx, product_id).id)
    if before is not None:
        query = query.where(StockLog.id < before)
    lines = list(ctx.db.scalars(query.order_by(StockLog.id.desc()).limit(limit + 1)))
    more = len(lines) > limit
    lines = lines[:limit]
    user_ids = {line.user_id for line in lines}
    names = dict(ctx.db.execute(select(User.id, User.display_name).where(User.id.in_(user_ids))).all())
    return {"lines": [_line_read(line, names) for line in lines], "next": lines[-1].id if more else None}


def undo(ctx: GroupContext, batch: int) -> dict:
    """Undo everything a batch booked. A removed entry comes back as it was; undoing twice does nothing."""
    lines = list(
        ctx.db.scalars(
            select(StockLog)
            .where(StockLog.group_id == ctx.group.id, StockLog.batch == batch)
            .order_by(StockLog.id.desc())
        )
    )
    if not lines:
        raise AppError(status.HTTP_404_NOT_FOUND, "batch_not_found", "Nothing to undo")
    touched: dict[int, Product] = {}
    for line in lines:
        if line.undone_at is not None:
            continue
        entry = ctx.db.get(StockEntry, line.entry_id) if line.entry_id is not None else None
        product = line.product
        touched[product.id] = product
        if line.kind in (MOVE, OPEN):
            if entry is not None:
                entry.location_id, entry.best_before = line.location_id, line.best_before
                entry.opened_on, entry.frozen_on = line.opened_on, line.frozen_on
        elif line.presence is not None:
            if line.presence > 0 and entry is not None:
                ctx.db.delete(entry)
            elif line.presence < 0 and entry is None:
                ctx.db.add(_restored(ctx, line, None))
        elif line.change is not None and line.change > 0:
            if entry is not None:
                entry.amount = limited((entry.amount or 0) - line.change)
                if entry.amount <= 0:
                    ctx.db.delete(entry)
        elif line.change is not None and line.change < 0:
            if entry is not None:
                entry.amount = limited((entry.amount or 0) - line.change)
            else:
                ctx.db.add(_restored(ctx, line, -line.change))
        line.undone_at, line.undone_by = utcnow(), ctx.user.id
        if line.shopping_item_id is not None:
            ctx.db.execute(update(ShoppingItem).where(ShoppingItem.id == line.shopping_item_id).values(stocked_at=None))
    ctx.db.flush()
    for product in touched.values():
        product.stock_version += 1
    for line in lines:
        if line.price_cents is not None:
            _price_undone(ctx, line)
    ctx.db.commit()
    return {"batch": batch, "short": [], "replayed": False}


def _price_undone(ctx: GroupContext, line: StockLog) -> None:
    """A purchase that is undone takes its price along: the product goes back to the price of the
    purchase before it. A price that came later (another purchase, the household's word) stays."""
    product = line.product
    if (product.price_cents, product.price_amount) != (line.price_cents, line.change):
        return
    earlier = ctx.db.scalar(
        select(StockLog)
        .where(
            StockLog.product_id == product.id,
            StockLog.kind == PURCHASE,
            StockLog.undone_at.is_(None),
            StockLog.price_cents.is_not(None),
            StockLog.change.is_not(None),
        )
        .order_by(StockLog.id.desc())
        .limit(1)
    )
    if earlier is None:
        product.price_cents = product.price_amount = None
    else:
        product.price_cents, product.price_amount = earlier.price_cents, earlier.change


def set_price(
    ctx: GroupContext,
    product_id: int,
    price_cents: int | None,
    amount: Fraction | None,
    unit_id: int | None,
    per_unit: Fraction | None = None,
) -> dict:
    """What the household says the product costs: ``price_cents`` for ``amount`` of a unit. None
    forgets the price. Purchases put away with a price replace it again."""
    product = get_product(ctx, product_id)
    if price_cents is None:
        product.price_cents = product.price_amount = None
    else:
        unit = _unit_for(ctx, product, unit_id)
        if not _has_stock_setup(ctx, product):
            product.stock_unit = _base_unit(ctx, unit)
            ctx.db.flush()
        counted = _in_stock_unit(ctx, product, amount or Fraction(1), unit, per_unit)
        product.price_cents, product.price_amount = price_cents, counted
    # The stock version stays: a price is no booking, and a count under way is still good
    ctx.db.commit()
    return product_stock(ctx, product.id)


def _restored(ctx: GroupContext, line: StockLog, amount: Fraction | None) -> StockEntry:
    return StockEntry(
        group_id=ctx.group.id,
        product_id=line.product_id,
        location_id=line.location_id,
        amount=amount,
        best_before=line.best_before,
        opened_on=line.opened_on,
        frozen_on=line.frozen_on,
        bought_amount=line.bought_amount,
    )


# ---------- Products ----------


def set_units(ctx: GroupContext, product_id: int, given: list[tuple[int, Fraction]]) -> dict:
    """The product's own units, all of them: (unit id, how much of the stock unit one of it is)."""
    product = get_product(ctx, product_id)
    seen = set()
    product.units.clear()
    ctx.db.flush()
    for unit_id, amount in given:
        unit = _get_unit(ctx, unit_id)
        if unit.id in seen or units.same(unit, product.stock_unit):
            continue
        seen.add(unit.id)
        product.units.append(ProductUnit(group_id=ctx.group.id, unit=unit, amount=amount))
    product.stock_version += 1
    ctx.db.commit()
    return product_stock(ctx, product.id)


def change_stock_unit(ctx: GroupContext, product: Product, unit_id: int | None) -> None:
    """Count the product in another unit: every amount it has is converted, or nothing changes."""
    unit = _get_unit(ctx, unit_id)
    if units.same(unit, product.stock_unit):
        return
    one = units.in_stock_unit(product, Fraction(1), unit)
    if one is None:
        # The product has no stock that would need converting yet
        nothing_kept = product.min_amount is None and not product.units and product.price_amount is None
        if not _entries(ctx, [product.id]) and nothing_kept:
            product.stock_unit = unit
            return
        raise _unit_unknown(product, unit)
    for entry in _entries(ctx, [product.id]):
        if entry.amount is not None:
            entry.amount = limited(entry.amount / one)
        if entry.bought_amount is not None:
            entry.bought_amount = limited(entry.bought_amount / one)
    for line in ctx.db.scalars(select(StockLog).where(StockLog.product_id == product.id, StockLog.change.is_not(None))):
        line.change = limited(line.change / one)
        if line.bought_amount is not None:
            line.bought_amount = limited(line.bought_amount / one)
    if product.min_amount is not None:
        product.min_amount = limited(product.min_amount / one)
    if product.price_amount is not None:
        product.price_amount = limited(product.price_amount / one)
    old = product.stock_unit
    for own in list(product.units):
        if units.same(own.unit, unit):
            product.units.remove(own)
        else:
            own.amount = limited(own.amount / one)
    # The old unit stays convertible: one of it is ``1 / one`` of the new one
    if old is not None and all(own.unit_id != old.id for own in product.units):
        product.units.append(ProductUnit(group_id=ctx.group.id, unit=old, amount=limited(1 / one)))
    product.stock_unit = unit
    product.stock_version += 1


def forget(ctx: GroupContext, product: Product) -> None:
    """Before a product is deleted: its journal and its own units go with it (it has no stock)."""
    ctx.db.execute(delete(StockLog).where(StockLog.product_id == product.id))
    product.units.clear()


def has_stock(ctx: GroupContext, product: Product) -> int:
    return ctx.db.scalar(select(func.count()).select_from(StockEntry).where(StockEntry.product_id == product.id))


def merge_into(ctx: GroupContext, product: Product, into: Product) -> None:
    """``product`` becomes ``into``: its stock and journal are converted to ``into``'s stock unit."""
    if product.presence_only != into.presence_only and (has_stock(ctx, product) and has_stock(ctx, into)):
        raise AppError(
            status.HTTP_409_CONFLICT,
            "merge_units",
            "One of the two is counted, the other only kept as there or not",
        )
    if not _has_stock_setup(ctx, product):
        forget(ctx, product)
        return
    if not _has_stock_setup(ctx, into):
        into.stock_unit, into.presence_only = product.stock_unit, product.presence_only
        into.min_amount = into.min_amount if into.min_amount is not None else product.min_amount
        factor = Fraction(1)
    else:
        factor = units.convert(into, Fraction(1), product.stock_unit, into.stock_unit)
        if factor is None:
            factor = units.convert(product, Fraction(1), product.stock_unit, into.stock_unit)
        if factor is None:
            raise AppError(
                status.HTTP_409_CONFLICT,
                "merge_units",
                "The two are counted in units that cannot be converted; give one of them the other's unit first",
            )
    for entry in _entries(ctx, [product.id]):
        entry.product_id = into.id
        if entry.amount is not None:
            entry.amount = limited(entry.amount * factor)
        if entry.bought_amount is not None:
            entry.bought_amount = limited(entry.bought_amount * factor)
    for line in ctx.db.scalars(select(StockLog).where(StockLog.product_id == product.id)):
        line.product_id = into.id
        if line.change is not None:
            line.change = limited(line.change * factor)
    known = {own.unit_id for own in into.units}
    for own in list(product.units):
        if own.unit_id not in known and not units.same(own.unit, into.stock_unit):
            into.units.append(ProductUnit(group_id=ctx.group.id, unit=own.unit, amount=limited(own.amount * factor)))
    product.units.clear()
    if into.tracked is None:
        into.tracked = product.tracked
    if into.location_id is None:
        into.location_id = product.location_id
    if into.shelf_days is None:
        into.shelf_days = product.shelf_days
    if into.price_cents is None and product.price_amount is not None:
        into.price_cents, into.price_amount = product.price_cents, limited(product.price_amount * factor)
    into.stock_version += 1
