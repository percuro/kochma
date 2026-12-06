"""What a household buys regularly: milk every week, coffee every month.

A staple names a product, an amount and how often. On its day the line goes on the shopping list
by itself, in the name of whoever set it up, unless the product is waiting there already; then
the day moves on. A loop in the app (app/web.py) looks every few minutes; running it twice adds
nothing twice, because the day has moved on by then.
"""

import logging
from datetime import UTC, date, datetime, timedelta

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.config import get_default_timezone_name, get_zone
from app.errors import AppError
from app.models.group import Group, Membership
from app.models.shopping import ShoppingItem, Staple
from app.models.user import User
from app.services import shopping_service
from app.services.access import GroupContext
from app.services.catalog_service import Kitchen, product_ref, unit_read

logger = logging.getLogger(__name__)

# How often: weekly, every two weeks, every four weeks ("monthly": the same weekday each time)
INTERVALS = (7, 14, 28)


def staple_read(staple: Staple) -> dict:
    return {
        "id": staple.id,
        "product": product_ref(staple.product),
        "amount": staple.amount,
        "unit": unit_read(staple.unit) if staple.unit else None,
        "note": staple.note,
        "every_days": staple.every_days,
        "next_on": staple.next_on,
        "paused": staple.paused,
    }


def _query(ctx: GroupContext):
    return (
        select(Staple)
        .where(Staple.group_id == ctx.group.id)
        .options(selectinload(Staple.product), selectinload(Staple.unit))
    )


def list_staples(ctx: GroupContext) -> list[dict]:
    staples = sorted(ctx.db.scalars(_query(ctx)), key=lambda staple: staple.product.name_key)
    return [staple_read(staple) for staple in staples]


def _get(ctx: GroupContext, staple_id: int) -> Staple:
    staple = ctx.db.scalar(_query(ctx).where(Staple.id == staple_id))
    if staple is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "staple_not_found", "This is not bought regularly (any more)")
    return staple


def _waiting(ctx: GroupContext, product_id: int) -> bool:
    """Whether the product is on the list and not ticked yet."""
    found = ctx.db.scalar(
        select(ShoppingItem.id).where(
            ShoppingItem.group_id == ctx.group.id,
            ShoppingItem.product_id == product_id,
            ShoppingItem.checked.is_(False),
        )
    )
    return found is not None


def _list(ctx: GroupContext, staple: Staple, today: date) -> bool:
    """Put the staple on the list unless it waits there, and move its day on; True when it was
    added (the caller commits)."""
    added = not _waiting(ctx, staple.product_id)
    if added:
        shopping_service.add_line(ctx, staple.product, staple.amount, staple.unit, staple.note)
    staple.next_on = today + timedelta(days=staple.every_days)
    return added


def save(ctx: GroupContext, today: date, every_days: int, text: str | None = None, item_id: int | None = None) -> dict:
    """Buy something regularly from now on. A typed line (``text``) says what and goes on the list
    now; a line of the list (``item_id``) is there already, so the next time comes after the
    interval. Both together: the line of the list as it is being rewritten. A product that is
    bought regularly already takes the new amount and interval."""
    item = shopping_service.get_item(ctx, item_id) if item_id is not None else None
    if text is not None:
        kitchen = Kitchen(ctx)
        parsed = kitchen.parse(text)
        product, amount, unit = kitchen.product(parsed.name), parsed.amount, kitchen.unit(parsed.unit)
        note = parsed.note
        ctx.db.flush()
    else:
        product, amount, unit, note = item.product, item.amount, item.unit, item.note
    if product.leftover_recipe_id is not None:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "staple_leftovers", "Leftovers are not bought")
    staple = ctx.db.scalar(_query(ctx).where(Staple.product_id == product.id))
    if staple is None:
        staple = Staple(group_id=ctx.group.id, product=product, created_by=ctx.user.id, next_on=today)
        ctx.db.add(staple)
    staple.amount, staple.unit, staple.note, staple.every_days, staple.paused = amount, unit, note, every_days, False
    if item is None:
        _list(ctx, staple, today)
    else:
        staple.next_on = today + timedelta(days=every_days)
    ctx.db.commit()
    return staple_read(_get(ctx, staple.id))


def update(ctx: GroupContext, staple_id: int, today: date, every_days: int | None, paused: bool | None) -> dict:
    staple = _get(ctx, staple_id)
    if every_days is not None and every_days != staple.every_days:
        # Counted from today: nobody knows any more when it was last bought
        staple.every_days = every_days
        staple.next_on = today + timedelta(days=every_days)
    if paused is not None and paused != staple.paused:
        staple.paused = paused
        if not paused and staple.next_on < today:
            # Back from a pause it is due at once, not for every time it missed
            staple.next_on = today
    ctx.db.commit()
    return staple_read(_get(ctx, staple.id))


def delete(ctx: GroupContext, staple_id: int) -> None:
    ctx.db.delete(_get(ctx, staple_id))
    ctx.db.commit()


def forget_product(ctx: GroupContext, product_id: int) -> None:
    """A product that is deleted is not bought any more (the caller commits)."""
    for staple in ctx.db.scalars(select(Staple).where(Staple.product_id == product_id)):
        ctx.db.delete(staple)


def move_product(ctx: GroupContext, product_id: int, into_id: int) -> None:
    """Two products merged into one: its staple goes along, unless the remaining one has its own
    (the caller commits)."""
    staple = ctx.db.scalar(select(Staple).where(Staple.product_id == product_id))
    if staple is None:
        return
    if ctx.db.scalar(select(Staple.id).where(Staple.product_id == into_id)) is not None:
        ctx.db.delete(staple)
    else:
        staple.product_id = into_id


def run_due(db: Session, now: datetime) -> int:
    """Put on their lists what is due today in each household's time zone (``now`` with a time
    zone); returns how many lines were added. One household that fails does not hold up the others."""
    latest = now.astimezone(UTC).date() + timedelta(days=1)
    due = db.scalars(select(Staple.group_id).where(Staple.paused.is_(False), Staple.next_on <= latest).distinct())
    added = 0
    for group_id in list(due):
        try:
            added += _run_group(db, group_id, now)
            db.commit()
        except Exception:
            db.rollback()
            logger.exception("Regular purchases of household %s failed", group_id)
    return added


def _run_group(db: Session, group_id: int, now: datetime) -> int:
    group = db.get(Group, group_id)
    today = now.astimezone(get_zone(group.timezone or get_default_timezone_name())).date()
    staples = db.scalars(
        select(Staple)
        .where(Staple.group_id == group_id, Staple.paused.is_(False), Staple.next_on <= today)
        .options(selectinload(Staple.product), selectinload(Staple.unit))
        .order_by(Staple.id)
    )
    added = 0
    for staple in list(staples):
        membership = db.scalar(
            select(Membership).where(Membership.group_id == group_id, Membership.user_id == staple.created_by)
        ) or db.scalar(select(Membership).where(Membership.group_id == group_id).order_by(Membership.id))
        if membership is None:
            continue
        ctx = GroupContext(db=db, user=db.get(User, membership.user_id), group=group, membership=membership)
        added += _list(ctx, staple, today)
    return added


def run_scheduled(session_factory) -> None:
    """One round of the loop, with its own database session."""
    with session_factory() as db:
        added = run_due(db, datetime.now(UTC))
        if added:
            logger.info("Regular purchases: %s lines added", added)


def export_rows(ctx: GroupContext) -> list[dict]:
    return [
        {
            "product_id": staple.product_id,
            "amount": staple.amount,
            "unit_id": staple.unit_id,
            "note": staple.note,
            "every_days": staple.every_days,
            "next_on": staple.next_on,
            "paused": staple.paused,
        }
        for staple in ctx.db.scalars(_query(ctx).order_by(Staple.id))
    ]
