"""Read a recipe from a web page.

Recipe sites describe their recipes for search engines in a block of structured data
(schema.org/Recipe as JSON-LD). That block is read; the page's layout is not. Nothing is saved:
the result fills the form, where it is read through and corrected.
"""

import html
import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

from fastapi import status

from app.config import url_import_enabled
from app.errors import AppError
from app.services import safe_fetch
from app.services.ingredient_parser import clean

MAX_PAGE_BYTES = 3 * 1024 * 1024
_TAG = re.compile(r"<[^>]{0,500}>")
_DURATION = re.compile(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+(?:\.\d+)?S)?)?$", re.IGNORECASE)
_NUMBER = re.compile(r"\d{1,3}")


class _Page(HTMLParser):
    """Collects the JSON-LD blocks and the name of the site."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks: list[str] = []
        self.site_name: str | None = None
        self._in_block = False
        self._buffer: list[str] = []

    def handle_starttag(self, tag, attrs):
        attributes = {name: value or "" for name, value in attrs}
        if tag == "script" and attributes.get("type", "").strip().lower() == "application/ld+json":
            self._in_block, self._buffer = True, []
        elif tag == "meta" and attributes.get("property", "").lower() == "og:site_name":
            self.site_name = self.site_name or attributes.get("content") or None

    def handle_endtag(self, tag):
        if tag == "script" and self._in_block:
            self._in_block = False
            self.blocks.append("".join(self._buffer))

    def handle_data(self, data):
        if self._in_block:
            self._buffer.append(data)


def _plain(value) -> str:
    """Text without markup or entities, on one line."""
    if not isinstance(value, str):
        return ""
    return clean(html.unescape(_TAG.sub(" ", html.unescape(value))))


def _multiline(value) -> list[str]:
    if not isinstance(value, str):
        return []
    text = html.unescape(re.sub(r"(?i)<\s*(br|/p|/li|/div)\s*/?>", "\n", value))
    return [line for line in (_plain(part) for part in text.splitlines()) if line]


def _types(node: dict) -> list[str]:
    kind = node.get("@type")
    return [str(item) for item in kind] if isinstance(kind, list) else [str(kind)]


def _find_recipe(node, depth: int = 0) -> dict | None:
    if depth > 6:
        return None
    if isinstance(node, list):
        for item in node:
            if (found := _find_recipe(item, depth + 1)) is not None:
                return found
    elif isinstance(node, dict):
        if "Recipe" in _types(node):
            return node
        for key in ("@graph", "mainEntity", "mainEntityOfPage"):
            if (found := _find_recipe(node.get(key), depth + 1)) is not None:
                return found
    return None


def _minutes(value) -> int | None:
    if not isinstance(value, str) or not (match := _DURATION.match(value.strip())):
        return None
    days, hours, minutes = (int(part or 0) for part in match.groups())
    total = days * 1440 + hours * 60 + minutes
    return total if 0 < total <= 10_000 else None


def _servings(value) -> int | None:
    for item in value if isinstance(value, list) else [value]:
        if isinstance(item, (int, float)) and not isinstance(item, bool) and 1 <= item <= 999:
            return int(item)
        if isinstance(item, str) and (match := _NUMBER.search(item)) and int(match.group()) >= 1:
            return int(match.group())
    return None


def _steps(value, depth: int = 0) -> list[str]:
    if depth > 4:
        return []
    if isinstance(value, str):
        return _multiline(value)
    if isinstance(value, list):
        return [step for item in value for step in _steps(item, depth + 1)]
    if isinstance(value, dict):
        if "itemListElement" in value:
            return _steps(value["itemListElement"], depth + 1)
        return _multiline(value.get("text") or value.get("name") or "")
    return []


def _tags(recipe: dict) -> list[str]:
    tags: list[str] = []
    for key in ("recipeCategory", "recipeCuisine", "keywords"):
        value = recipe.get(key)
        parts = value if isinstance(value, list) else str(value or "").split(",")
        for part in parts:
            tag = _plain(part)
            if tag and len(tag) <= 40 and tag.casefold() not in {known.casefold() for known in tags}:
                tags.append(tag)
    return tags[:8]


def _image(value, base: str) -> str | None:
    if isinstance(value, list):
        return next((found for item in value if (found := _image(item, base))), None)
    if isinstance(value, dict):
        return _image(value.get("url") or value.get("contentUrl"), base)
    if isinstance(value, str) and value.strip():
        address = urljoin(base, value.strip())
        if urlsplit(address).scheme in ("http", "https") and len(address) <= 2000:
            return address
    return None


def _name_of(value) -> str | None:
    if isinstance(value, list):
        value = value[0] if value else None
    if isinstance(value, dict):
        value = value.get("name")
    return _plain(value)[:120] or None


def read_page(body: str, url: str) -> dict:
    """The recipe a page describes, as a draft for the form; raises import_no_recipe if it describes none."""
    page = _Page()
    try:
        page.feed(body)
    except Exception:  # noqa: BLE001  a page that cannot be read to its end may still have given its data
        pass
    recipe = None
    for block in page.blocks:
        try:
            recipe = _find_recipe(json.loads(block, strict=False))
        except (ValueError, RecursionError):
            continue
        if recipe is not None:
            break
    title = _plain(recipe.get("name")) if recipe else ""
    if not recipe or not title:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "import_no_recipe",
            "This page does not describe a recipe in a way the import can read",
        )
    prep, cook, total = (_minutes(recipe.get(key)) for key in ("prepTime", "cookTime", "totalTime"))
    if cook is None and total is not None:
        cook = total - (prep or 0) if total > (prep or 0) else None
    ingredients = recipe.get("recipeIngredient") or recipe.get("ingredients") or []
    lines = (
        [_plain(item)[:300] for item in ingredients if isinstance(item, str)] if isinstance(ingredients, list) else []
    )
    return {
        "title": title[:160],
        "description": "\n".join(_multiline(recipe.get("description")))[:2000] or None,
        "servings": _servings(recipe.get("recipeYield")),
        "prep_minutes": prep,
        "cook_minutes": cook,
        "source_url": url[:500],
        "source_name": _name_of(recipe.get("publisher")) or _plain(page.site_name)[:120] or urlsplit(url).hostname,
        "tags": _tags(recipe),
        "ingredients": [{"text": line, "section": None} for line in lines if line][:200],
        "steps": [step[:5000] for step in _steps(recipe.get("recipeInstructions"))][:100],
        "image_url": _image(recipe.get("image"), url),
    }


def import_url(url: str) -> dict:
    if not url_import_enabled():
        raise AppError(status.HTTP_404_NOT_FOUND, "import_off", "Importing from a web address is turned off")
    url = url.strip()
    if "://" not in url:
        url = f"https://{url}"
    page = safe_fetch.fetch(url, max_bytes=MAX_PAGE_BYTES, accept="text/html,application/xhtml+xml;q=0.9,*/*;q=0.5")
    try:
        body = page.body.decode(page.charset or "utf-8", errors="replace")
    except LookupError:
        body = page.body.decode("utf-8", errors="replace")
    return read_page(body, page.url)
