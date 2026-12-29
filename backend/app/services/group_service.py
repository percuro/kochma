import secrets
from datetime import date, timedelta

from fastapi import status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_default_timezone_name, get_invite_expiry_days, get_public_url, is_valid_timezone
from app.errors import AppError
from app.models.ai_usage import AiUsage
from app.models.api_token import ApiToken
from app.models.audit import AuditEntry
from app.models.group import ROLE_ADMIN, Group, Invite, Membership
from app.models.idempotency import IdempotencyKey
from app.models.plan import MealSlot, PlanEntry
from app.models.product import Aisle, Location, Product, ProductCode, ProductUnit, Unit
from app.models.recipe import (
    CookLog,
    Ingredient,
    Recipe,
    RecipePhoto,
    RecipeRating,
    RecipeShare,
    RecipeTag,
    Step,
)
from app.models.shopping import ShoppingItem, Staple, Store, StoreAisle
from app.models.stock import StockEntry, StockLog
from app.models.taste import Dislike, Eater, ProductFoodGroup
from app.models.user import User
from app.models.web import WebSourceHidden
from app.schemas.group import GroupUpdate
from app.services import catalog_service, cost_service, photo_store, taste_service
from app.services.access import GroupContext
from app.services.audit_service import record
from app.services.auth_service import AuthService, utcnow
from app.services.limits import check_new_group, check_new_member


def groups_of(db: Session, user: User) -> list[dict]:
    rows = (
        db.query(Membership, Group)
        .join(Group, Group.id == Membership.group_id)
        .filter(Membership.user_id == user.id, Membership.active.is_(True))
        .order_by(Group.name)
        .all()
    )
    return [
        {"id": group.id, "name": group.name, "role": membership.role, "uses_pantry": group.uses_pantry}
        for membership, group in rows
    ]


# What a household can switch on or off beyond plan, recipes and shopping list
PARTS = ("uses_pantry", "uses_costs", "uses_nutrition")


def create_group(db: Session, user: User, name: str, language: str | None = None) -> Group:
    check_new_group(db, user.id)
    language = language or (user.locale or "")[:2]
    group = Group(
        name=name.strip(),
        language=language if language in ("de", "en") else "en",
        # It starts with plan, recipes and shopping list; the rest is switched on when it is wanted
        **dict.fromkeys(PARTS, False),
    )
    db.add(group)
    db.flush()
    catalog_service.seed(db, group)
    db.add(Membership(group_id=group.id, user_id=user.id, role=ROLE_ADMIN))
    taste_service.add_member(db, group.id, user.id)
    db.commit()
    db.refresh(group)
    return group


def group_read(ctx: GroupContext, today: date) -> dict:
    rows = (
        ctx.db.query(Membership, User)
        .join(User, User.id == Membership.user_id)
        .filter(Membership.group_id == ctx.group.id)
        .order_by(Membership.active.desc(), User.display_name)
        .all()
    )
    return {
        "id": ctx.group.id,
        "name": ctx.group.name,
        "timezone": ctx.group.timezone,
        "effective_timezone": ctx.group.timezone or get_default_timezone_name(),
        "language": ctx.group.language,
        "currency": ctx.group.currency,
        "weekly_budget_cents": ctx.group.weekly_budget_cents,
        **{part: getattr(ctx.group, part) for part in PARTS},
        "today": today.isoformat(),
        "my_role": ctx.membership.role,
        "members": [
            {
                "user_id": user.id,
                "username": user.username,
                "display_name": user.display_name,
                "role": membership.role,
                "active": membership.active,
                "deleted": user.is_deleted,
            }
            for membership, user in rows
        ],
    }


def update_group(ctx: GroupContext, data: GroupUpdate) -> None:
    ctx.require_admin()
    changes: dict = {}
    if data.name is not None:
        ctx.group.name = changes["name"] = data.name.strip()
    if "timezone" in data.model_fields_set:
        if data.timezone is not None and not is_valid_timezone(data.timezone):
            raise AppError(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "timezone_invalid", "Unknown time zone", timezone=data.timezone
            )
        ctx.group.timezone = changes["timezone"] = data.timezone
    if data.language is not None and data.language != ctx.group.language:
        renamed = catalog_service.relabel(ctx.db, ctx.group, ctx.group.language, data.language)
        ctx.group.language = changes["language"] = data.language
        changes["renamed"] = renamed
    if data.currency is not None:
        if data.currency not in cost_service.CURRENCIES:
            raise AppError(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "currency_invalid", "Unknown currency", currency=data.currency
            )
        ctx.group.currency = changes["currency"] = data.currency
    if "weekly_budget_cents" in data.model_fields_set:
        ctx.group.weekly_budget_cents = changes["weekly_budget_cents"] = data.weekly_budget_cents
    for part in PARTS:
        wanted = getattr(data, part)
        if wanted is not None and wanted != getattr(ctx.group, part):
            setattr(ctx.group, part, wanted)
            changes[part] = wanted
    if changes:
        record(ctx, "group", ctx.group.id, "update", changes)
    ctx.db.commit()


def count_admins(db: Session, group_id: int) -> int:
    """Active admins of a household."""
    return (
        db.query(Membership)
        .filter(Membership.group_id == group_id, Membership.role == ROLE_ADMIN, Membership.active.is_(True))
        .count()
    )


def update_member(ctx: GroupContext, user_id: int, role: str | None, active: bool | None) -> None:
    ctx.require_admin()
    membership = (
        ctx.db.query(Membership).filter(Membership.group_id == ctx.group.id, Membership.user_id == user_id).first()
    )
    if membership is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "member_not_found", "Member not found")
    if membership.user.is_deleted and (active or role == ROLE_ADMIN):
        raise AppError(status.HTTP_409_CONFLICT, "member_deleted", "This account has been deleted")
    if active and not membership.active:
        check_new_member(ctx.db, ctx.group.id)
        check_new_group(ctx.db, user_id)
    if role is not None:
        membership.role = role
    if active is not None:
        membership.active = active
    ctx.db.flush()
    if count_admins(ctx.db, ctx.group.id) == 0:
        ctx.db.rollback()
        raise AppError(status.HTTP_409_CONFLICT, "last_admin", "The household needs at least one admin")
    record(ctx, "member", user_id, "update", {"role": role, "active": active})
    ctx.db.commit()


def _withdraw_invite(ctx: GroupContext, token: str) -> None:
    """Before another link takes its place. Who came in with it already does not get a second one to pass on."""
    earlier = (Invite.token_hash == AuthService.hash_token(token), Invite.group_id == ctx.group.id)
    if ctx.db.execute(delete(Invite).where(*earlier, Invite.used_at.is_(None))).rowcount:
        return
    if ctx.db.scalar(select(Invite.id).where(*earlier)) is not None:
        raise AppError(status.HTTP_409_CONFLICT, "invite_used", "Somebody already came in with this link")


def create_invite(
    ctx: GroupContext, email: str | None = None, valid_for: timedelta | None = None, instead_of: str | None = None
) -> dict:
    """One-time link into the household: PUBLIC_URL/invite#<token> (the token never reaches server logs).

    With instead_of (the token of an earlier link) that one stops working.
    """
    ctx.require_admin()
    if instead_of is not None:
        _withdraw_invite(ctx, instead_of)
    token = secrets.token_urlsafe(32)
    expires_at = utcnow() + (valid_for or timedelta(days=get_invite_expiry_days()))
    invite = Invite(
        group_id=ctx.group.id,
        token_hash=AuthService.hash_token(token),
        created_by=ctx.user.id,
        expires_at=expires_at,
        email=email,
    )
    ctx.db.add(invite)
    ctx.db.flush()
    record(ctx, "invite", invite.id, "create")
    ctx.db.commit()
    return {"url": f"{get_public_url()}/invite#{token}", "token": token, "expires_at": expires_at}


def delete_group_data(db: Session, group_id: int) -> None:
    """Delete a household with everything in it, children first (the caller commits).

    Explicit order instead of relying on ON DELETE CASCADE: every table that belongs to a
    household is listed here, so a new one cannot be forgotten silently
    (tests/test_isolation.py checks the list against the models).
    """
    member_ids = list(db.scalars(select(Membership.user_id).where(Membership.group_id == group_id)))
    kitchen = (
        # Keys for other apps reach only this household
        ApiToken,
        WebSourceHidden,
        PlanEntry,
        MealSlot,
        Dislike,
        Eater,
        ProductFoodGroup,
        AiUsage,
        StockLog,
        StockEntry,
        Staple,
        StoreAisle,
        Store,
        ShoppingItem,
        CookLog,
        RecipeShare,
        RecipeRating,
        RecipePhoto,
        RecipeTag,
        Step,
        Ingredient,
        Recipe,
        ProductUnit,
        ProductCode,
        Product,
        Location,
        Aisle,
        Unit,
    )
    for model in kitchen:
        db.execute(delete(model).where(model.group_id == group_id))
    photo_store.remove_after_commit(db, group_id=group_id)
    db.execute(delete(AuditEntry).where(AuditEntry.group_id == group_id))
    db.execute(delete(IdempotencyKey).where(IdempotencyKey.group_id == group_id))
    db.execute(delete(Invite).where(Invite.group_id == group_id))
    db.execute(delete(Membership).where(Membership.group_id == group_id))
    db.execute(delete(Group).where(Group.id == group_id))
    delete_orphans(db, member_ids)


def delete_orphans(db: Session, user_ids: list[int]) -> None:
    """Remove the anonymous rows of deleted accounts that are no longer in any household."""
    if not user_ids:
        return
    still_member = select(Membership.user_id).where(Membership.user_id.in_(user_ids))
    db.execute(delete(User).where(User.id.in_(user_ids), User.id.not_in(still_member), User.deleted_at.is_not(None)))


def delete_group(ctx: GroupContext, confirm_name: str) -> None:
    ctx.require_admin()
    if confirm_name.strip() != ctx.group.name.strip():
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "group_name_mismatch", "The name does not match the household"
        )
    delete_group_data(ctx.db, ctx.group.id)
    ctx.db.commit()
