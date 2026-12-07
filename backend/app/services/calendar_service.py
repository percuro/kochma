"""The meal plan as a calendar that other apps subscribe to (iCalendar, RFC 5545).

Each planned meal is an all-day event on its day ("Abendessen: Lasagne"), from two weeks back to
eight weeks ahead. All-day because a meal has a day and a name, not a time; marked as free time,
so it does not block a calendar. Written by hand: the format needed here is a dozen lines, and a
library would be one more thing to keep up to date.

A calendar app cannot send a header, so this one route also takes its key in the address
(token_service.QUERY_KEY_ROUTES), and the key needs the scope "calendar", which opens nothing else.
"""

from datetime import UTC, date, datetime, timedelta
from urllib.parse import urlsplit

from app import config
from app.models.plan import KIND_RECIPE, PlanEntry
from app.services import plan_service
from app.services.access import GroupContext

BACK_DAYS = 14
AHEAD_DAYS = 56
# How often a calendar app is asked to look again
REFRESH = "PT1H"
MAX_OCTETS = 75

NAMES = {"de": "Essensplan", "en": "Meal plan"}
PORTIONS = {"de": ("Portion", "Portionen"), "en": ("portion", "portions")}


def _text(value: str) -> str:
    """A text value: backslash, semicolon, comma and line breaks are escaped."""
    value = value.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,")
    return value.replace("\r\n", "\\n").replace("\n", "\\n").replace("\r", "\\n")


def _fold(line: str) -> list[str]:
    """Lines longer than 75 octets continue on the next line after a space; never inside a character."""
    lines, current, size = [], "", 0
    for char in line:
        octets = len(char.encode("utf-8"))
        if size + octets > MAX_OCTETS:
            lines.append(current)
            current, size = " ", 1
        current += char
        size += octets
    lines.append(current)
    return lines


def _day(value: date) -> str:
    return value.strftime("%Y%m%d")


def _summary(entry: PlanEntry) -> str:
    title = plan_service._title(entry) or ""
    return f"{entry.slot.name}: {title}" if entry.slot is not None else title


def _description(entry: PlanEntry, language: str) -> str:
    parts = []
    if entry.kind == KIND_RECIPE and entry.servings:
        one, many = PORTIONS.get(language, PORTIONS["en"])
        parts.append(f"{entry.servings} {one if entry.servings == 1 else many}")
    if entry.note and entry.note != plan_service._title(entry):
        parts.append(entry.note)
    return "\n".join(parts)


def feed(ctx: GroupContext, today: date) -> str:
    public = config.get_public_url()
    host = urlsplit(public).hostname or config.APP_SLUG
    language = ctx.group.language if ctx.group.language in NAMES else "en"
    name = f"{NAMES[language]} ({ctx.group.name})"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        f"PRODID:-//{_text(config.APP_NAME)}//Meal plan//{language.upper()}",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"NAME:{_text(name)}",
        f"X-WR-CALNAME:{_text(name)}",
        f"REFRESH-INTERVAL;VALUE=DURATION:{REFRESH}",
        f"X-PUBLISHED-TTL:{REFRESH}",
    ]
    start, end = today - timedelta(days=BACK_DAYS), today + timedelta(days=AHEAD_DAYS)
    # With METHOD, DTSTAMP is when the feed was written (RFC 5545, 3.8.7.2); SEQUENCE counts the changes
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    for entry in plan_service._entries_between(ctx, start, end):
        summary = _summary(entry)
        if not summary:
            continue
        lines += [
            "BEGIN:VEVENT",
            f"UID:plan-{entry.id}@{host}",
            f"DTSTAMP:{stamp}",
            f"SEQUENCE:{max(entry.version - 1, 0)}",
            f"DTSTART;VALUE=DATE:{_day(entry.day)}",
            f"DTEND;VALUE=DATE:{_day(entry.day + timedelta(days=1))}",
            f"SUMMARY:{_text(summary)}",
        ]
        if description := _description(entry, language):
            lines.append(f"DESCRIPTION:{_text(description)}")
        if entry.kind == KIND_RECIPE and entry.recipe_id is not None:
            lines.append(f"URL:{public}/g/{ctx.group.id}/recipes/{entry.recipe_id}")
        lines += ["TRANSP:TRANSPARENT", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "".join(f"{folded}\r\n" for line in lines for folded in _fold(line))
