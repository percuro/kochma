"""Which push notifications go to whom, and when.

Reminders come from a loop in the app (see app/web.py) that calls ``run_due`` once a minute;
``sent_notifications`` remembers what went out, so a restart never repeats one.

Two reminders a day, at hours each person sets (in the household's time zone):
- in the morning, what runs out today or tomorrow or is past its date;
- in the evening, for tomorrow's recipes: what to take out of the freezer, the recipe's own
  note for the day before, what is cooked ahead for later meals, and what is missing and not
  on the shopping list yet.
Each goes out once per person, household and day, and only when it has something to say.
"""

import json
import logging
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

from fastapi import BackgroundTasks
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_default_timezone_name, get_push_settings, get_zone
from app.db.database import SessionLocal
from app.models.group import Group, Membership
from app.models.push import PushSubscription, SentNotification
from app.models.user import User, UserSession
from app.schemas.notifications import NotifySettings
from app.services import plan_service, push, stock_service
from app.services.access import GroupContext
from app.services.mail_texts import pick_locale
from app.services.push import Message, Target

logger = logging.getLogger(__name__)

KEEP_SENT = timedelta(days=60)
# A reminder still goes out this many hours after its hour (after a restart), not later
WINDOW_HOURS = 3
# At most this many names in one message; the app shows the rest
MAX_NAMES = 6


def settings_of(user: User) -> NotifySettings:
    if not user.notify:
        return NotifySettings()
    try:
        return NotifySettings.model_validate_json(user.notify)
    except ValueError:
        return NotifySettings()


def store_settings(db: Session, user: User, settings: NotifySettings) -> None:
    user.notify = settings.model_dump_json()
    db.commit()


def naive_utc(now: datetime) -> datetime:
    return now.astimezone(UTC).replace(tzinfo=None) if now.tzinfo else now


# --- Texts --------------------------------------------------------------------


def _test_text(locale: str) -> tuple[str, str]:
    if locale == "de":
        return "Benachrichtigungen funktionieren", "So sehen Erinnerungen auf diesem Gerät aus."
    return "Notifications work", "This is how reminders look on this device."


def _names(names: list[str], locale: str) -> str:
    shown = names[:MAX_NAMES]
    rest = len(names) - len(shown)
    word = "und" if locale == "de" else "and"
    if rest:
        more = f"{rest} weitere" if locale == "de" else f"{rest} more"
        return f"{', '.join(shown)} {word} {more}"
    if len(shown) == 1:
        return shown[0]
    return f"{', '.join(shown[:-1])} {word} {shown[-1]}"


def _expiring_text(locale: str, gone: list[str], today: list[str], tomorrow: list[str]) -> tuple[str, str]:
    de = locale == "de"
    parts = []
    if today:
        parts.append(("Heute: " if de else "Today: ") + _names(today, locale))
    if tomorrow:
        parts.append(("Morgen: " if de else "Tomorrow: ") + _names(tomorrow, locale))
    if gone:
        parts.append(("Abgelaufen: " if de else "Past its date: ") + _names(gone, locale))
    return ("Bald aufbrauchen" if de else "Use soon"), ". ".join(parts) + "."


def _tomorrow_text(locale: str, plans: list[dict], prep: bool, missing: bool) -> tuple[str, str] | None:
    de = locale == "de"
    lines = []
    for plan in plans:
        todo = []
        if prep and plan.get("cook_ahead"):
            portions = plan["cook_ahead"]
            todo.append(f"vorkochen, {portions} Portionen" if de else f"cook ahead, {portions} portions")
        if prep and plan["thaw"]:
            todo.append(f"{_names(plan['thaw'], locale)} auftauen" if de else f"thaw {_names(plan['thaw'], locale)}")
        if prep and plan["prep_ahead"]:
            todo.append(plan["prep_ahead"])
        if missing and plan["missing"]:
            todo.append(("fehlt: " if de else "missing: ") + _names(plan["missing"], locale))
        if todo:
            lines.append(f"{plan['title']}: {'; '.join(todo)}")
    if not lines:
        return None
    return ("Für morgen" if de else "For tomorrow"), "\n".join(lines)


# --- Recipients ---------------------------------------------------------------


def _subscriptions(db: Session, user_ids: list[int], now: datetime) -> dict[int, list[PushSubscription]]:
    """Subscriptions of logins that are still valid."""
    if not user_ids:
        return {}
    rows = db.scalars(
        select(PushSubscription)
        .join(UserSession, UserSession.id == PushSubscription.session_id)
        .where(PushSubscription.user_id.in_(user_ids), UserSession.expires_at > naive_utc(now))
    )
    found: dict[int, list[PushSubscription]] = {}
    for row in rows:
        found.setdefault(row.user_id, []).append(row)
    return found


def _messages(
    subscriptions: dict[int, list[PushSubscription]], user: User, build: Callable[[str], Message]
) -> list[tuple[Target, Message]]:
    return [
        (push.target_of(subscription), build(pick_locale(user.locale, subscription.locale)))
        for subscription in subscriptions.get(user.id, [])
    ]


def deliver_later(background: BackgroundTasks, db: Session, items: list[tuple[Target, Message]]) -> None:
    if not items:
        return
    bind = db.get_bind()

    def run() -> None:
        with Session(bind=bind) as session:
            push.deliver(session, items)

    background.add_task(run)


# --- Events -------------------------------------------------------------------


def push_test_items(db: Session, user: User, session_id: int, now: datetime) -> list[tuple[Target, Message]]:
    """A test message to this device only."""
    subscriptions = [s for s in _subscriptions(db, [user.id], now).get(user.id, []) if s.session_id == session_id]
    items = []
    for subscription in subscriptions:
        title, body = _test_text(pick_locale(user.locale, subscription.locale))
        items.append((push.target_of(subscription), Message(title, body, "/profile", "test")))
    return items


# --- Reminders ----------------------------------------------------------------


def _claim(db: Session, user_id: int, kind: str, ref_id: int) -> bool:
    """Mark a reminder as sent; False if it was sent before."""
    exists = db.scalar(
        select(SentNotification.id).where(
            SentNotification.user_id == user_id, SentNotification.kind == kind, SentNotification.ref_id == ref_id
        )
    )
    if exists is not None:
        return False
    db.add(SentNotification(user_id=user_id, kind=kind, ref_id=ref_id))
    return True


def _window_day(local: datetime, hour: int) -> date | None:
    """The day whose reminder at ``hour`` is due at ``local``, or None outside its window."""
    since = (local.hour - hour) % 24
    if since >= WINDOW_HOURS:
        return None
    return (local - timedelta(hours=since)).date()


def _members(db: Session, user_ids: list[int]) -> dict[int, list[tuple[Membership, User]]]:
    """Group id -> the active members among ``user_ids``."""
    rows = db.execute(
        select(Membership, User)
        .join(User, User.id == Membership.user_id)
        .where(
            Membership.user_id.in_(user_ids),
            Membership.active.is_(True),
            User.is_active.is_(True),
            User.deleted_at.is_(None),
        )
        .order_by(Membership.group_id, Membership.id)
    ).all()
    found: dict[int, list[tuple[Membership, User]]] = {}
    for membership, user in rows:
        found.setdefault(membership.group_id, []).append((membership, user))
    return found


def _group_reminders(
    db: Session,
    group: Group,
    members: list[tuple[Membership, User]],
    subscriptions: dict[int, list[PushSubscription]],
    groups_of: dict[int, int],
    now: datetime,
) -> list[tuple[Target, Message]]:
    local = now.replace(tzinfo=UTC).astimezone(get_zone(group.timezone or get_default_timezone_name()))
    morning = []
    evening = []
    for _membership, user in members:
        wanted = settings_of(user)
        if wanted.expiring and (day := _window_day(local, wanted.morning_hour)) is not None:
            morning.append((user, wanted, day))
        if (wanted.prep or wanted.missing) and (day := _window_day(local, wanted.evening_hour)) is not None:
            evening.append((user, wanted, day))
    if not morning and not evening:
        return []
    membership, user = members[0]
    ctx = GroupContext(db=db, user=user, group=group, membership=membership)
    found = stock_service.holdings(ctx)
    items: list[tuple[Target, Message]] = []

    def titled(title: str, user: User) -> str:
        # Someone in more than one household is told which one
        return f"{title} · {group.name}" if groups_of.get(user.id, 0) > 1 else title

    expiring_on: dict[date, list[dict]] = {}
    for user, _wanted, day in morning:
        if day not in expiring_on:
            until = day + timedelta(days=1)
            soon = stock_service.expiring(found.values(), day)
            expiring_on[day] = [item for item in soon if item["best_before"] <= until]
        soon = expiring_on[day]
        if not soon:
            continue
        gone = sorted({item["name"] for item in soon if item["best_before"] < day})
        today = sorted({item["name"] for item in soon if item["best_before"] == day} - set(gone))
        tomorrow = sorted({item["name"] for item in soon if item["best_before"] > day} - set(gone) - set(today))

        def build(locale: str, gone=gone, today=today, tomorrow=tomorrow, user=user) -> Message:
            title, body = _expiring_text(locale, gone, today, tomorrow)
            return Message(titled(title, user), body, f"/g/{group.id}/pantry", f"expiring-{group.id}")

        found_items = _messages(subscriptions, user, build)
        if found_items and _claim(db, user.id, f"morning:{day.isoformat()}", group.id):
            items += found_items

    plans_on: dict[date, list[dict]] = {}
    for user, wanted, day in evening:
        if day not in plans_on:
            plans_on[day] = plan_service.tomorrow(ctx, day, found)
        plans = plans_on[day]
        if not plans:
            continue
        locales = {pick_locale(user.locale, s.locale) for s in subscriptions.get(user.id, [])}
        if not any(_tomorrow_text(locale, plans, wanted.prep, wanted.missing) for locale in locales):
            continue

        def build_evening(locale: str, plans=plans, wanted=wanted, user=user) -> Message:
            title, body = _tomorrow_text(locale, plans, wanted.prep, wanted.missing) or ("", "")
            return Message(titled(title, user), body, f"/g/{group.id}/plan", f"tomorrow-{group.id}")

        found_items = _messages(subscriptions, user, build_evening)
        if found_items and _claim(db, user.id, f"evening:{day.isoformat()}", group.id):
            items += found_items
    return items


def run_due(db: Session, now: datetime) -> list[tuple[Target, Message]]:
    """Reminders that are due now; claims them (commits) and returns what to send. Also forgets
    what was sent long ago."""
    if get_push_settings() is None:
        return []
    now = naive_utc(now)
    items: list[tuple[Target, Message]] = []
    user_ids = list(
        db.scalars(
            select(PushSubscription.user_id)
            .join(UserSession, UserSession.id == PushSubscription.session_id)
            .where(UserSession.expires_at > now)
            .distinct()
        )
    )
    if user_ids:
        subscriptions = _subscriptions(db, user_ids, now)
        members = _members(db, user_ids)
        groups_of: dict[int, int] = {}
        for rows in members.values():
            for _membership, user in rows:
                groups_of[user.id] = groups_of.get(user.id, 0) + 1
        for group_id, rows in members.items():
            group = db.get(Group, group_id)
            if group is not None:
                items += _group_reminders(db, group, rows, subscriptions, groups_of, now)
    db.execute(delete(SentNotification).where(SentNotification.created_at < now - KEEP_SENT))
    db.commit()
    return items


def run_scheduled() -> None:
    """One round of the reminder loop, with its own database session."""
    with SessionLocal() as db:
        items = run_due(db, datetime.now(UTC))
        if items:
            push.deliver(db, items)


def export_rows(db: Session, user: User) -> dict:
    """For "my data": the settings and which devices receive notifications."""
    rows = db.scalars(select(PushSubscription).where(PushSubscription.user_id == user.id))
    return {
        "settings": json.loads(settings_of(user).model_dump_json()),
        "devices": [
            {
                "created_at": row.created_at.isoformat(),
                "last_success_at": row.last_success_at.isoformat() if row.last_success_at else None,
                "push_service": row.endpoint.split("/")[2],
            }
            for row in rows
        ],
    }
