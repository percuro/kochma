"""The text of a post on a social platform, for a link someone shares.

Measured from a server (November 2026): TikTok's page of a post carries its caption; Instagram
gives a server nothing without a login. So a TikTok link fills the text field, and for
Instagram the app says to paste the caption or add screenshots. Videos are never loaded: a
recipe that is only spoken is in no text.
"""

import json
import re
from urllib.parse import urlsplit

from fastapi import status

from app.config import url_import_enabled
from app.errors import AppError
from app.services import safe_fetch

MAX_PAGE_BYTES = 3 * 1024 * 1024
_DATA = re.compile(rb'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', re.DOTALL)
TIKTOK = ("tiktok.com",)
NO_TEXT = ("instagram.com", "facebook.com", "fb.watch", "threads.net", "threads.com")


def _host(url: str) -> str:
    return (urlsplit(url if "://" in url else f"https://{url}").hostname or "").lower()


def _is(host: str, names: tuple[str, ...]) -> bool:
    return any(host == name or host.endswith(f".{name}") for name in names)


def platform(url: str) -> str | None:
    """ "tiktok", "no_text" (a platform that gives a server no text) or None for any other address."""
    host = _host(url)
    if _is(host, TIKTOK):
        return "tiktok"
    if _is(host, NO_TEXT):
        return "no_text"
    return None


def _needs_text() -> AppError:
    return AppError(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        "social_needs_text",
        "This platform gives the post's text only to its own app: paste the caption or add screenshots",
    )


def caption(url: str) -> dict:
    """{"text", "source_url", "source_name"} of a TikTok post; raises social_needs_text when there is no text to get."""
    if not url_import_enabled():
        raise AppError(status.HTTP_404_NOT_FOUND, "import_off", "Importing from a web address is turned off")
    url = url.strip()
    if "://" not in url:
        url = f"https://{url}"
    if platform(url) != "tiktok":
        raise _needs_text()
    try:
        page = safe_fetch.fetch(url, max_bytes=MAX_PAGE_BYTES, accept="text/html")
    except AppError as error:
        if error.code == "fetch_refused":
            raise
        raise _needs_text() from None
    match = _DATA.search(page.body)
    try:
        data = json.loads(match.group(1)) if match else {}
        post = data["__DEFAULT_SCOPE__"]["webapp.video-detail"]["itemInfo"]["itemStruct"]
        text = str(post.get("desc") or "").strip()
        author = post.get("author") or {}
        name = str(author.get("nickname") or author.get("uniqueId") or "").strip()
    except (ValueError, KeyError, TypeError, AttributeError):
        text, name = "", ""
    if not text:
        raise _needs_text()
    return {
        "text": text[:20_000],
        "source_url": page.url[:500],
        "source_name": f"TikTok: {name}"[:120] if name else "TikTok",
    }
