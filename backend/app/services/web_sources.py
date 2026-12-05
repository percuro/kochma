"""Links to recipes on other sites: "new on …" on the recipes page.

The operator names the sites (WEB_SOURCES); the server reads their feeds or sitemaps now and then
and keeps the title, the address and a date of each recipe, nothing else: no text, no picture.
Taking a recipe over fetches its page with the ordinary import from a web address, as when
someone pastes the link. So nothing of another site ships with the app or is copied ahead.

A feed holds the last few recipes; its links are kept for LINK_DAYS after the feed last named
them, so the list grows into the recent weeks. A sitemap names all recipes of a site; what it
no longer names is gone. A sitemap has no titles: the title is made from the address first and
then read from the page, a few pages per round (CHECK_TITLES_PER_ROUND), politely slowly.
"""

import gzip
import html
import logging
import re
import xml.etree.ElementTree as ET
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit

from fastapi import status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.config import ConfigError, get_web_sources_value, url_import_enabled
from app.errors import AppError
from app.models.recipe import Recipe
from app.models.web import WebFetch, WebLink, WebSourceHidden
from app.services import recipe_import, safe_fetch
from app.services.access import GroupContext
from app.services.auth_service import utcnow

logger = logging.getLogger(__name__)

FEED_HOURS = 3
SITEMAP_HOURS = 24
# A source that failed is tried again sooner than its usual interval, but not every round
RETRY_HOURS = 1
LINK_DAYS = 60
CHECK_TITLES_PER_ROUND = 20
MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
MAX_PAGE_BYTES = 2 * 1024 * 1024
MAX_LINKS_PER_SOURCE = 5000
PAGE_SIZE = 30
FEED_ACCEPT = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9"


@dataclass(frozen=True)
class Source:
    key: str
    name: str
    # The site's address; links to other hosts are not taken
    home: str
    language: str | None
    # "feed" (RSS or Atom), "sitemap", or "auto" (decided by the document)
    kind: str
    url: str
    # The path of a recipe (a feed also names articles and collections); None takes every link
    keep: str | None = None


# Checked on 2026-12-03 (see docs/importing.md); others can be added by an operator as Name=URL
REGISTRY: dict[str, Source] = {
    source.key: source
    for source in (
        Source(
            "chefkoch",
            "Chefkoch",
            "https://www.chefkoch.de",
            "de",
            "feed",
            "https://www.chefkoch.de/rss/rezept-des-tages.php",
            r"^/rezepte/",
        ),
        Source(
            "eatsmarter",
            "EAT SMARTER",
            "https://eatsmarter.de",
            "de",
            "feed",
            "https://eatsmarter.de/rezepte-des-tages/feed",
            r"^/rezepte/",
        ),
        Source(
            "essen-und-trinken",
            "essen & trinken",
            "https://www.essen-und-trinken.de",
            "de",
            "feed",
            "https://www.essen-und-trinken.de/feed/rss/",
            r"^/rezepte/",
        ),
        Source(
            "zuckerjagdwurst",
            "Zucker&Jagdwurst",
            "https://www.zuckerjagdwurst.com",
            "de",
            "sitemap",
            "https://www.zuckerjagdwurst.com/sitemap.xml",
            r"^/de/rezepte/[^/]+$",
        ),
        Source(
            "allrecipes",
            "Allrecipes",
            "https://www.allrecipes.com",
            "en",
            "feed",
            "https://feeds-api.dotdashmeredith.com/v1/rss/google/afd5e9ea-c220-419e-9135-d8457772e240",
            r"^/recipe/",
        ),
        Source(
            "seriouseats",
            "Serious Eats",
            "https://www.seriouseats.com",
            "en",
            "feed",
            "https://feeds-api.dotdashmeredith.com/v1/rss/google/ad57d421-0ff5-41e7-a5da-f2167b6d7f7a",
            r"-recipe(-\d+)?/?$",
        ),
    )
}


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:30] or "site"


def _host(url: str) -> str:
    host = (urlsplit(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def parse_setting(value: str) -> list[Source]:
    """WEB_SOURCES: keys of the registry and own entries "Name=https://…", separated by commas."""
    sources: list[Source] = []
    for entry in (part.strip() for part in value.split(",")):
        if not entry:
            continue
        if "=" in entry:
            name, url = (part.strip() for part in entry.split("=", 1))
            parts = urlsplit(url)
            if not name or parts.scheme not in ("http", "https") or not parts.hostname:
                raise ConfigError(f"WEB_SOURCES: {entry!r} is not Name=https://… (a feed or a sitemap)")
            home = f"{parts.scheme}://{parts.netloc}"
            source = Source(f"own-{_slug(name)}", name[:60], home, None, "auto", url)
        elif entry.lower() in REGISTRY:
            source = REGISTRY[entry.lower()]
        else:
            known = ", ".join(REGISTRY)
            raise ConfigError(f"WEB_SOURCES: unknown site {entry!r} (known: {known}; or Name=https://…)")
        if any(other.key == source.key for other in sources):
            raise ConfigError(f"WEB_SOURCES names {source.key!r} twice")
        sources.append(source)
    return sources


def configured() -> list[Source]:
    """The operator's sites; none when the import from a web address is off (taking over needs it)."""
    if not url_import_enabled():
        return []
    return parse_setting(get_web_sources_value())


def enabled() -> bool:
    return bool(configured())


# ---------- Reading feeds and sitemaps ----------


@dataclass(frozen=True)
class Found:
    url: str
    title: str
    published: datetime | None
    # The title was made from the address and should be read from the page
    from_address: bool = False


class Unreadable(Exception):
    """The document is no feed or sitemap this module reads."""


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _child(element: ET.Element, name: str) -> ET.Element | None:
    return next((child for child in element if _local(child.tag) == name), None)


def _text(element: ET.Element | None) -> str:
    return "".join(element.itertext()).strip() if element is not None else ""


def clean_title(text: str) -> str:
    """A title as a site writes it into a feed or a page: entities, tags and runs of space removed."""
    text = html.unescape(html.unescape(text))
    text = re.sub(r"<[^>]*>", " ", text)
    return re.sub(r"\s+", " ", text).strip()[:200]


def _date(text: str) -> datetime | None:
    text = text.strip()
    if not text:
        return None
    try:
        value = parsedate_to_datetime(text)
    except (TypeError, ValueError, IndexError):
        try:
            value = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            # A day without a time, as some feeds write it: "Thu, 03 Dec 2026 +0100"
            day = re.search(r"(\d{1,2}) ([A-Za-z]{3}) (\d{4})", text)
            try:
                value = datetime.strptime(" ".join(day.groups()), "%d %b %Y") if day else None
            except ValueError:
                value = None
            if value is None:
                return None
    if value.tzinfo is not None:
        value = value.astimezone(UTC).replace(tzinfo=None)
    return value


def title_from_address(url: str) -> str:
    """ "…/de/rezepte/cremiges-veganes-pilz-risotto" → "Cremiges veganes pilz risotto"."""
    segment = next((part for part in reversed(urlsplit(url).path.split("/")) if part), "")
    segment = re.sub(r"\.html?$", "", segment)
    words = re.sub(r"[-_]+", " ", segment).strip()
    return (words[:1].upper() + words[1:])[:200] or url[:200]


def parse(body: bytes) -> tuple[str, list[Found]]:
    """The kind of document ("feed" or "sitemap") and what it names. Raises Unreadable."""
    if body[:2] == b"\x1f\x8b":
        try:
            body = gzip.decompress(body)
        except (OSError, EOFError) as exc:
            raise Unreadable("broken gzip") from exc
        if len(body) > MAX_DOCUMENT_BYTES * 4:
            raise Unreadable("too large")
    try:
        # ElementTree resolves no external entities, and Python's expat limits entity expansion
        root = ET.fromstring(body)
    except ET.ParseError as exc:
        raise Unreadable(f"not XML ({exc})") from exc
    kind = _local(root.tag)
    found: list[Found] = []
    if kind in ("rss", "RDF"):
        for item in root.iter():
            if _local(item.tag) != "item":
                continue
            link = _text(_child(item, "link")) or _text(_child(item, "guid"))
            title = clean_title(_text(_child(item, "title")))
            date = _date(_text(_child(item, "pubDate")) or _text(_child(item, "date")))
            if link and title:
                found.append(Found(link, title, date))
        return "feed", found
    if kind == "feed":
        for entry in root:
            if _local(entry.tag) != "entry":
                continue
            links = [child for child in entry if _local(child.tag) == "link"]
            link = next((x.get("href", "") for x in links if x.get("rel", "alternate") == "alternate"), "")
            title = clean_title(_text(_child(entry, "title")))
            date = _date(_text(_child(entry, "published")) or _text(_child(entry, "updated")))
            if link and title:
                found.append(Found(link, title, date))
        return "feed", found
    if kind == "urlset":
        for entry in root:
            if _local(entry.tag) != "url":
                continue
            link = _text(_child(entry, "loc"))
            if link:
                found.append(Found(link, title_from_address(link), _date(_text(_child(entry, "lastmod"))), True))
        return "sitemap", found
    if kind == "sitemapindex":
        raise Unreadable("a sitemap index; name one of its sitemaps")
    raise Unreadable(f"neither a feed nor a sitemap ({kind or 'unknown'})")


def recipes_of(source: Source, found: list[Found]) -> list[Found]:
    """What is a recipe on the source's own site; each address once."""
    host = _host(source.home)
    keep = re.compile(source.keep) if source.keep else None
    seen: set[str] = set()
    result = []
    for item in found:
        parts = urlsplit(item.url.strip())
        if parts.scheme not in ("http", "https") or _host(item.url) != host or len(item.url) > 500:
            continue
        if keep is not None and not keep.search(parts.path):
            continue
        url = item.url.strip().split("#", 1)[0]
        if url in seen:
            continue
        seen.add(url)
        result.append(Found(url, item.title, item.published, item.from_address))
    return result[:MAX_LINKS_PER_SOURCE]


# ---------- Rounds ----------

Fetcher = Callable[[str, int, str], safe_fetch.Fetched]


def _fetch(url: str, max_bytes: int, accept: str) -> safe_fetch.Fetched:
    return safe_fetch.fetch(url, max_bytes=max_bytes, accept=accept)


@dataclass
class Outcome:
    source: str
    ok: bool
    count: int
    error: str | None = None


def _due(last: WebFetch | None, source_kind: str, now: datetime) -> bool:
    if last is None:
        return True
    hours = (FEED_HOURS if source_kind != "sitemap" else SITEMAP_HOURS) if last.ok else RETRY_HOURS
    return now - last.fetched_at >= timedelta(hours=hours)


def _store(db: Session, source: Source, kind: str, found: list[Found], now: datetime) -> int:
    existing = {link.url: link for link in db.scalars(select(WebLink).where(WebLink.source == source.key))}
    # Another source may name the same address (an operator's own entry for a site of the registry)
    others = select(WebLink.url).where(WebLink.source != source.key, WebLink.url.in_([item.url for item in found]))
    taken = set(db.scalars(others))
    for item in found:
        link = existing.get(item.url)
        if link is None:
            if item.url in taken:
                continue
            db.add(
                WebLink(
                    source=source.key,
                    url=item.url,
                    title=item.title,
                    title_checked=not item.from_address,
                    published=item.published,
                    first_seen=now,
                    last_seen=now,
                )
            )
            continue
        link.last_seen = now
        if item.published is not None:
            link.published = item.published
        if not item.from_address:
            link.title, link.title_checked = item.title, True
    if kind == "sitemap":
        # A sitemap names all of the site: what it no longer names is gone
        named = {item.url for item in found}
        gone = [link.id for url, link in existing.items() if url not in named]
        if gone:
            db.execute(delete(WebLink).where(WebLink.id.in_(gone)))
    else:
        old = now - timedelta(days=LINK_DAYS)
        db.execute(delete(WebLink).where(WebLink.source == source.key, WebLink.last_seen < old))
    return len(found)


def _note(db: Session, key: str, now: datetime, ok: bool, count: int, error: str | None) -> None:
    row = db.get(WebFetch, key) or WebFetch(source=key)
    row.fetched_at, row.ok, row.count, row.error = now, ok, count, (error or None) and error[:200]
    db.merge(row)


def refresh_source(db: Session, source: Source, now: datetime, fetch: Fetcher | None = None) -> Outcome:
    """Read one source and store what it names; a failure keeps the links there are."""
    fetch = fetch or _fetch
    try:
        fetched = fetch(source.url, MAX_DOCUMENT_BYTES, FEED_ACCEPT)
        kind, found = parse(fetched.body)
        if source.kind != "auto" and kind != source.kind:
            raise Unreadable(f"expected a {source.kind}, got a {kind}")
        recipes = recipes_of(source, found)
        if not recipes:
            raise Unreadable("no recipe links")
        count = _store(db, source, kind, recipes, now)
    except (AppError, Unreadable) as exc:
        db.rollback()
        reason = exc.detail["message"] if isinstance(exc, AppError) else str(exc)
        _note(db, source.key, now, False, 0, reason)
        db.commit()
        logger.warning("Web source %s: %s", source.key, reason)
        return Outcome(source.key, False, 0, reason)
    _note(db, source.key, now, True, count, None)
    db.commit()
    return Outcome(source.key, True, count)


PAGE_TITLE = re.compile(
    r"""<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']|"""
    r"""<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']|<title[^>]*>(.*?)</title>""",
    re.IGNORECASE | re.DOTALL,
)


def page_title(body: bytes, site_name: str, url: str = "") -> str | None:
    """The name of the recipe on a page, as the import would read it; else the title the page
    gives itself (og:title, else <title>) up to its first "|" and without the site's name."""
    text = body.decode("utf-8", errors="replace")
    try:
        name = clean_title(recipe_import.read_page(text, url).get("title") or "")
    except AppError:
        name = ""
    if name:
        return name
    match = PAGE_TITLE.search(text)
    if match is None:
        return None
    title = clean_title(next(group for group in match.groups() if group)).split(" | ", 1)[0].strip()
    site = re.sub(r"[^a-z0-9]", "", site_name.lower())
    for separator in (" – ", " — ", " - "):
        head, _, tail = title.rpartition(separator)
        if head and site and site in re.sub(r"[^a-z0-9]", "", tail.lower()):
            title = head.strip()
            break
    return title or None


def check_titles(db: Session, source: Source, fetch: Fetcher | None = None, limit: int = CHECK_TITLES_PER_ROUND) -> int:
    """Titles made from addresses, read from their pages; the newest first. A page that cannot
    be read keeps the title from its address."""
    fetch = fetch or _fetch
    links = db.scalars(
        select(WebLink)
        .where(WebLink.source == source.key, WebLink.title_checked.is_(False))
        .order_by(func.coalesce(WebLink.published, WebLink.first_seen).desc())
        .limit(limit)
    ).all()
    for link in links:
        try:
            title = page_title(fetch(link.url, MAX_PAGE_BYTES, "text/html").body, source.name, link.url)
        except AppError:
            title = None
        if title:
            link.title = title
        link.title_checked = True
        db.commit()
    return len(links)


def run_round(db: Session, now: datetime, fetch: Fetcher | None = None, force: bool = False) -> list[Outcome]:
    """Read the sources that are due (all with ``force``), then a few titles of each sitemap."""
    outcomes = []
    for source in configured():
        last = db.get(WebFetch, source.key)
        if force or _due(last, source.kind, now):
            outcomes.append(refresh_source(db, source, now, fetch))
        check_titles(db, source, fetch)
    return outcomes


def run_scheduled(session_factory) -> None:
    if not enabled():
        return
    with session_factory() as db:
        for outcome in run_round(db, utcnow()):
            if outcome.ok:
                logger.info("Web source %s: %d recipes", outcome.source, outcome.count)


# ---------- What a household sees ----------


def address_key(url: str) -> str:
    """An address as two recipes are compared: no scheme, no www., no query, no slash at the end."""
    parts = urlsplit(url.strip())
    return f"{_host(url)}{parts.path.rstrip('/')}"


def _hidden(ctx: GroupContext) -> set[str]:
    return set(ctx.db.scalars(select(WebSourceHidden.source).where(WebSourceHidden.group_id == ctx.group.id)))


def _source(key: str) -> Source:
    source = next((source for source in configured() if source.key == key), None)
    if source is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "web_source_not_found", "No such site")
    return source


def overview(db: Session, hidden: set[str] | None = None) -> list[dict]:
    """Each site with how its last reading went (for the administration and the household)."""
    hidden = hidden or set()
    counts = dict(db.execute(select(WebLink.source, func.count()).group_by(WebLink.source)).all())
    result = []
    for source in configured():
        last = db.get(WebFetch, source.key)
        result.append(
            {
                "key": source.key,
                "name": source.name,
                "home": source.home,
                "language": source.language,
                "hidden": source.key in hidden,
                "links": counts.get(source.key, 0),
                "fetched_at": last.fetched_at if last else None,
                "ok": last.ok if last else None,
                "error": last.error if last else None,
            }
        )
    return result


def sources(ctx: GroupContext) -> list[dict]:
    return overview(ctx.db, _hidden(ctx))


def set_hidden(ctx: GroupContext, key: str, hidden: bool) -> None:
    _source(key)
    row = ctx.db.get(WebSourceHidden, (ctx.group.id, key))
    if hidden and row is None:
        ctx.db.add(WebSourceHidden(group_id=ctx.group.id, source=key))
    elif not hidden and row is not None:
        ctx.db.delete(row)
    ctx.db.commit()


def links(ctx: GroupContext, source: str | None, q: str | None, offset: int) -> dict:
    """The newest recipes of the sites the household sees, PAGE_SIZE at a time."""
    names = {source.key: source.name for source in configured()}
    shown = [key for key in names if key not in _hidden(ctx)]
    if source is not None:
        if source not in names:
            raise AppError(status.HTTP_404_NOT_FOUND, "web_source_not_found", "No such site")
        shown = [key for key in shown if key == source]
    query = select(WebLink).where(WebLink.source.in_(shown))
    for word in (q or "").split()[:8]:
        escaped = word.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query = query.where(func.lower(WebLink.title).like(f"%{escaped}%", escape="\\"))
    rows = ctx.db.scalars(
        query.order_by(func.coalesce(WebLink.published, WebLink.first_seen).desc(), WebLink.id.desc())
        .offset(offset)
        .limit(PAGE_SIZE + 1)
    ).all()
    saved = {
        address_key(url): recipe_id
        for recipe_id, url in ctx.db.execute(
            select(Recipe.id, Recipe.source_url).where(Recipe.group_id == ctx.group.id, Recipe.source_url.is_not(None))
        )
    }
    return {
        "links": [
            {
                "id": link.id,
                "source": link.source,
                "site": names[link.source],
                "url": link.url,
                "title": link.title,
                "date": link.published or link.first_seen,
                "saved_recipe_id": saved.get(address_key(link.url)),
            }
            for link in rows[:PAGE_SIZE]
        ],
        "more": len(rows) > PAGE_SIZE,
    }
