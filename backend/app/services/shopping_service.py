"""The shopping list of a household.

Lines of the same product are merged when their amounts can be added (same unit, two mass or
two volume units, or a unit the household has given the product, see app.services.units).
Ticking is a state anyone may set at any time, the last one wins. Changing a line needs the
version it was read with: a change made on another device in between is reported (409
changed_elsewhere), never overwritten silently.
"""

from fractions import Fraction

from fastapi import status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import selectinload

from app.errors import AppError
from app.models.product import Product, Unit
from app.models.recipe import Recipe
from app.models.shopping import ShoppingItem
from app.services import idempotency, product_picture, units
from app.services.access import GroupContext
from app.services.auth_service import utcnow
from app.services.catalog_service import Kitchen, product_ref, unit_read
from app.services.quantity import limited


def item_read(item: ShoppingItem) -> dict:
    return {
        "id": item.id,
        "product": product_ref(item.product),
        "aisle_id": item.product.aisle_id,
        "amount": item.amount,
        "unit": unit_read(item.unit),
        "note": item.note,
        "recipe": {"id": item.recipe.id, "title": item.recipe.title} if item.recipe else None,
        "checked": item.checked,
        "version": item.version,
        # For "put it into the pantry": whether it is there already, and whether the pantry keeps the product
        "stocked": item.stocked_at is not None,
        "tracked": item.product.tracked,
        "picture": product_picture.read(item.product),
    }


def _query(ctx: GroupContext):
    return (
        select(ShoppingItem)
        .where(ShoppingItem.group_id == ctx.group.id)
        .options(selectinload(ShoppingItem.product), selectinload(ShoppingItem.unit), selectinload(ShoppingItem.recipe))
    )


def list_items(ctx: GroupContext) -> dict:
    return {"items": [item_read(item) for item in ctx.db.scalars(_query(ctx).order_by(ShoppingItem.id))]}


def get_item(ctx: GroupContext, item_id: int) -> ShoppingItem:
    item = ctx.db.scalar(_query(ctx).where(ShoppingItem.id == item_id))
    if item is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "item_not_found", "This line is no longer on the list")
    return item


def added_amount(amount: Fraction | None, unit: Unit | None, to: ShoppingItem) -> Fraction | None:
    """``amount`` in the unit of the line ``to``, if the two can be added; None otherwise.

    Besides two mass or two volume units, the product's own units count: a pack of butter and
    100 g of butter add up once the household has said what a pack weighs.
    """
    if amount is None or to.amount is None:
        return None
    return units.convert(to.product, amount, unit, to.unit)


def add_line(
    ctx: GroupContext,
    product: Product,
    amount: Fraction | None,
    unit: Unit | None,
    note: str | None = None,
    recipe: Recipe | None = None,
) -> ShoppingItem:
    """Add to an open line of the same product if the amounts add up, otherwise a new line (the caller commits)."""
    ctx.db.flush()
    open_lines = ctx.db.scalars(
        _query(ctx).where(ShoppingItem.product_id == product.id, ShoppingItem.checked.is_(False))
    ).all()
    for line in open_lines:
        if amount is None and line.amount is None:
            line.note = line.note or note
            return line
        if (more := added_amount(amount, unit, line)) is not None:
            line.amount = limited(line.amount + more)
            line.note = line.note or note
            if line.recipe_id != (recipe.id if recipe else None):
                line.recipe = None
            line.version += 1
            return line
    item = ShoppingItem(
        group_id=ctx.group.id,
        product=product,
        amount=amount,
        unit=unit,
        note=note,
        recipe=recipe,
        created_by=ctx.user.id,
    )
    ctx.db.add(item)
    return item


def add_text(ctx: GroupContext, text: str, key: str | None = None) -> tuple[dict, bool]:
    """A typed line; returns it and whether an earlier request with ``key`` had added it already."""
    if (earlier := idempotency.previous(ctx, key, "item")) is not None:
        return item_read(idempotency.load(ctx, earlier, get_item)), True
    kitchen = Kitchen(ctx)
    parsed = kitchen.parse(text)
    item = add_line(ctx, kitchen.product(parsed.name), parsed.amount, kitchen.unit(parsed.unit), parsed.note)
    ctx.db.flush()
    item_id = idempotency.commit(ctx, key, "item", item.id)
    return item_read(get_item(ctx, item_id)), item_id != item.id


def update_item(ctx: GroupContext, item_id: int, checked: bool | None, text: str | None, version: int | None) -> dict:
    item = get_item(ctx, item_id)
    if text is not None:
        if version != item.version:
            raise AppError(
                status.HTTP_409_CONFLICT,
                "changed_elsewhere",
                "This was changed on another device in the meantime",
                version=item.version,
            )
        kitchen = Kitchen(ctx)
        parsed = kitchen.parse(text)
        product = kitchen.product(parsed.name)
        if product is not item.product:
            item.recipe = None
        item.product, item.amount, item.unit, item.note = product, parsed.amount, kitchen.unit(parsed.unit), parsed.note
        item.version += 1
    if checked is not None and checked != item.checked:
        item.checked = checked
        item.checked_at = utcnow() if checked else None
        item.checked_by = ctx.user.id if checked else None
        # Ticked is bought; taken back it was not. Counted in the database: two phones may tick at once
        ctx.db.flush()
        ctx.db.execute(
            update(Product)
            .where(Product.id == item.product_id)
            .values(times_bought=func.max(0, Product.times_bought + (1 if checked else -1)))
        )
    ctx.db.commit()
    return item_read(get_item(ctx, item_id))


def delete_item(ctx: GroupContext, item_id: int) -> None:
    ctx.db.delete(get_item(ctx, item_id))
    ctx.db.commit()


def clear_checked(ctx: GroupContext) -> int:
    """After shopping: what is ticked leaves the list."""
    result = ctx.db.execute(
        delete(ShoppingItem).where(ShoppingItem.group_id == ctx.group.id, ShoppingItem.checked.is_(True))
    )
    ctx.db.commit()
    return result.rowcount
