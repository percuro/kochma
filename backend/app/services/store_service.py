"""The shops a household buys in.

The aisles belong to the household, and a product has one aisle wherever it is bought. A store is
only an order of its own for those aisles, and a mark on the ones it does not have: the list is
then sorted the way that shop is walked through, and what it does not sell stands apart. A
household without stores keeps the one order of its aisles.
"""

from fastapi import status
from sqlalchemy import delete, func, select

from app.errors import AppError
from app.models.product import Aisle
from app.models.shopping import Store, StoreAisle
from app.services.access import GroupContext
from app.services.catalog_service import list_aisles
from app.services.ingredient_parser import clean

# More shops than anyone goes to
MAX_STORES = 12


def _stores(ctx: GroupContext) -> list[Store]:
    return list(ctx.db.scalars(select(Store).where(Store.group_id == ctx.group.id).order_by(Store.position, Store.id)))


def _get(ctx: GroupContext, store_id: int) -> Store:
    store = ctx.db.scalar(select(Store).where(Store.id == store_id, Store.group_id == ctx.group.id))
    if store is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "store_not_found", "Store not found")
    return store


def _orders(ctx: GroupContext, aisles: list[Aisle]) -> dict[int, list[dict]]:
    """For each store, every aisle of the household in the store's order: those the store was put
    in order with first, then the ones added since, in the household's order."""
    rows = ctx.db.scalars(
        select(StoreAisle).where(StoreAisle.group_id == ctx.group.id).order_by(StoreAisle.position, StoreAisle.id)
    )
    known = {aisle.id for aisle in aisles}
    orders: dict[int, list[dict]] = {}
    for row in rows:
        if row.aisle_id in known:
            orders.setdefault(row.store_id, []).append({"aisle_id": row.aisle_id, "hidden": row.hidden})
    return orders


def _read(store: Store, order: list[dict], aisles: list[Aisle]) -> dict:
    placed = {item["aisle_id"] for item in order}
    rest = [{"aisle_id": aisle.id, "hidden": False} for aisle in aisles if aisle.id not in placed]
    return {"id": store.id, "name": store.name, "aisles": order + rest}


def list_stores(ctx: GroupContext) -> list[dict]:
    aisles = list_aisles(ctx)
    orders = _orders(ctx, aisles)
    return [_read(store, orders.get(store.id, []), aisles) for store in _stores(ctx)]


def _one(ctx: GroupContext, store: Store) -> dict:
    aisles = list_aisles(ctx)
    return _read(store, _orders(ctx, aisles).get(store.id, []), aisles)


def create_store(ctx: GroupContext, name: str) -> dict:
    """A new store starts with the household's order of aisles and all of them."""
    count = ctx.db.scalar(select(func.count()).select_from(Store).where(Store.group_id == ctx.group.id))
    if count >= MAX_STORES:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "store_limit", f"At most {MAX_STORES} stores", max=MAX_STORES
        )
    last = ctx.db.scalar(select(func.max(Store.position)).where(Store.group_id == ctx.group.id))
    store = Store(group_id=ctx.group.id, name=clean(name), position=(last if last is not None else -1) + 1)
    ctx.db.add(store)
    ctx.db.commit()
    return _one(ctx, store)


def rename_store(ctx: GroupContext, store_id: int, name: str) -> dict:
    store = _get(ctx, store_id)
    store.name = clean(name)
    ctx.db.commit()
    return _one(ctx, store)


def delete_store(ctx: GroupContext, store_id: int) -> None:
    store = _get(ctx, store_id)
    ctx.db.execute(delete(StoreAisle).where(StoreAisle.store_id == store.id))
    ctx.db.delete(store)
    ctx.db.commit()


def set_aisles(ctx: GroupContext, store_id: int, items: list[tuple[int, bool]]) -> dict:
    """The way through this store: every aisle of the household once, in order, each with whether
    the store has it."""
    store = _get(ctx, store_id)
    aisles = list_aisles(ctx)
    if sorted(aisle_id for aisle_id, _ in items) != sorted(aisle.id for aisle in aisles):
        raise AppError(
            status.HTTP_409_CONFLICT, "aisles_changed", "The aisles have changed in the meantime; load them again"
        )
    ctx.db.execute(delete(StoreAisle).where(StoreAisle.store_id == store.id))
    for position, (aisle_id, hidden) in enumerate(items):
        ctx.db.add(
            StoreAisle(group_id=ctx.group.id, store_id=store.id, aisle_id=aisle_id, position=position, hidden=hidden)
        )
    ctx.db.commit()
    return _one(ctx, store)


def forget_aisle(ctx: GroupContext, aisle: Aisle) -> None:
    """An aisle that is removed leaves every store (the caller commits)."""
    ctx.db.execute(delete(StoreAisle).where(StoreAisle.aisle_id == aisle.id))


def export_rows(ctx: GroupContext) -> list[dict]:
    """For the household export: each store with the aisles it was put in order with."""
    rows = ctx.db.scalars(
        select(StoreAisle).where(StoreAisle.group_id == ctx.group.id).order_by(StoreAisle.position, StoreAisle.id)
    )
    placed: dict[int, list[dict]] = {}
    for row in rows:
        placed.setdefault(row.store_id, []).append({"aisle_id": row.aisle_id, "hidden": row.hidden})
    return [
        {"name": store.name, "position": store.position, "aisles": placed.get(store.id, [])} for store in _stores(ctx)
    ]
