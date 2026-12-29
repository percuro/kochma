from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.models.group import Group
from app.models.user import User

SCOPE_READ = "read"
SCOPE_SHOPPING = "shopping"
# Only the meal plan as a calendar feed, for a calendar app that keeps its key in the address
SCOPE_CALENDAR = "calendar"
# Planning meals from the household's recipes and tidying the list. Only a connection with the
# household's overview gets it (connect_service), no key made by hand
SCOPE_KITCHEN = "kitchen"
# Making a one-time link into the household for somebody the overview invites (connect_service.invite).
# Also only for a connection, and only from somebody who may invite here themselves
SCOPE_INVITE = "invite"
SCOPES = (SCOPE_READ, SCOPE_SHOPPING, SCOPE_KITCHEN, SCOPE_CALENDAR, SCOPE_INVITE)


class ApiToken(Base):
    """A key for another app (Home Assistant, a shortcut): reads a household and/or writes its
    shopping list for its owner, with "kitchen" also its meal plan, and with "invite" lets somebody
    into the household; nothing else (see token_service). Only its hash is stored."""

    __tablename__ = "api_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    # A key reaches one household; leaving it makes the key useless
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(80), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    # Comma-separated, e.g. "read,shopping"
    scopes: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # None: does not expire
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    user: Mapped[User] = relationship()
    group: Mapped[Group] = relationship()

    @property
    def scope_set(self) -> frozenset[str]:
        return frozenset(scope for scope in self.scopes.split(",") if scope)
