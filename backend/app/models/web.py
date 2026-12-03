"""Links to recipes on other sites, read from their feeds and sitemaps (see app/services/web_sources.py).

Only the title, the address and a date are kept: what a feed or a sitemap says to anyone. The
recipe itself is fetched when someone takes it over, by the ordinary import from a web address.
"""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base


class WebLink(Base):
    """A recipe on another site, shared by all households of the instance."""

    __tablename__ = "web_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    url: Mapped[str] = mapped_column(String(500), nullable=False, unique=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    # False while the title is only made from the address (a sitemap names no titles)
    title_checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # When the site published or last changed it, as far as it says
    published: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    first_seen: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    last_seen: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class WebFetch(Base):
    """The last time a source was read, and how it went."""

    __tablename__ = "web_fetches"

    source: Mapped[str] = mapped_column(String(40), primary_key=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ok: Mapped[bool] = mapped_column(Boolean, nullable=False)
    error: Mapped[str | None] = mapped_column(String(200), nullable=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class WebSourceHidden(Base):
    """A source a household does not want to see."""

    __tablename__ = "web_source_hidden"

    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), primary_key=True)
    source: Mapped[str] = mapped_column(String(40), primary_key=True)
