"""Which push notifications go to whom, and when.

Reminders come from a loop in the app (see app/web.py) that calls ``run_due`` once a minute;
``sent_notifications`` remembers what went out, so a restart never repeats one.

So far there is only the test message: reminders for best-before dates and the meal plan
are added to ``run_due`` when those exist.
"""

import json
import logging
from datetime import UTC, datetime, timedelta

from fastapi import BackgroundTasks
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_push_settings
from app.db.database import SessionLocal
from app.models.push import PushSubscription, SentNotification
from app.models.user import User, UserSession
from app.schemas.notifications import NotifySettings
from app.services import push
from app.services.mail_texts import pick_locale
from app.services.push import Message, Target

logger = logging.getLogger(__name__)

KEEP_SENT = timedelta(days=60)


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


def run_due(db: Session, now: datetime) -> list[tuple[Target, Message]]:
    """Reminders that are due now (none yet), and the cleanup of what was sent long ago."""
    if get_push_settings() is None:
        return []
    now = naive_utc(now)
    items: list[tuple[Target, Message]] = []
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
