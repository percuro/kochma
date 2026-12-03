"""Discover recipes: search the catalogue that ships with the app and suggest what suits a household.

Nothing of the catalogue belongs to a household until it is saved; saving goes through the
ordinary recipe form (the draft), so lines become the household's products the usual way. What
the licence asks for (source, authors, licence, what was changed) is kept with the saved recipe.

Suggestions weigh what is in the pantry, leave out what someone is allergic to, put what
someone does not like further down, and change every day.
"""

import hashlib
import json
import logging
import re
import sqlite3
import threading
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from fastapi import status
from sqlalchemy import select

from app.catalog import store
from app.config import catalog_drafts_enabled, catalog_enabled, catalog_images_enabled, get_photos_dir
from app.errors import AppError
from app.models.product import Product
from app.models.recipe import CatalogDismissal, Recipe
from app.models.stock import StockEntry
from app.models.taste import LEVEL_ALLERGY
from app.services import photo_image, safe_fetch, taste_service
from app.services.access import GroupContext
from app.services.catalog_ids import CATALOG_ID
from app.services.login_rate_limiter import LoginRateLimiter

logger = logging.getLogger(__name__)

_CATALOG_ID = re.compile(CATALOG_ID)
PAGE = 24
MAX_QUERY_WORDS = 6
# Lines that say nothing about what a household has: everyone has them, or nobody counts them
STAPLES = frozenset(
    "salz pfeffer wasser öl zucker salt pepper water oil sugar olivenöl speiseöl rapsöl leitungswasser"
    " olive_oil vegetable_oil".replace("_", " ").split(" ")
) | {"olive oil", "vegetable oil", "salz und pfeffer", "salt and pepper", "black pepper", "schwarzer pfeffer"}
IMAGE_HOSTS = ("https://upload.wikimedia.org/",)
IMAGE_MAX_BYTES = 3 * 1024 * 1024
# Pictures fetched from Commons per household and hour (the cache answers repeats)
image_limiter = LoginRateLimiter("catalog_images", window_seconds=60 * 60, account_limit=300, ip_limit=10**9)


def _off() -> AppError:
    return AppError(status.HTTP_404_NOT_FOUND, "catalog_off", "The recipe catalogue is turned off")


def _not_found() -> AppError:
    return AppError(status.HTTP_404_NOT_FOUND, "catalog_not_found", "No such recipe in the catalogue")


# ---------- The index, read once per process ----------


@dataclass(frozen=True)
class _Entry:
    rowid: int
    id: str
    lang: str
    source: str
    reviewed: bool
    has_image: bool
    meals: frozenset[str]
    # A translation: the recipe it translates
    translated_from: str | None
    # (name key, food groups, words of the name)
    lines: tuple[tuple[str, tuple[str, ...], frozenset[str]], ...]


_lock = threading.Lock()
_entries: tuple[Path, list[_Entry]] | None = None


def _connect() -> sqlite3.Connection:
    if not catalog_enabled():
        raise _off()
    return store.connect()


def _all() -> list[_Entry]:
    """Every recipe with what it is made of, for suggestions; read once per index file."""
    global _entries
    path = store.path()
    with _lock:
        if _entries is not None and _entries[0] == path:
            return _entries[1]
        db = store.connect()
        try:
            lines: dict[int, list] = {}
            for row in db.execute("SELECT recipe, name_key, groups FROM ingredients"):
                key = row["name_key"]
                lines.setdefault(row["recipe"], []).append((key, tuple(row["groups"].split()), _stems(key)))
            found = [
                _Entry(
                    row["rowid"],
                    row["id"],
                    row["lang"],
                    row["source"],
                    bool(row["reviewed"]),
                    bool(row["has_image"]),
                    frozenset(row["meals"].split()),
                    row["translated_from"],
                    tuple(lines.get(row["rowid"], ())),
                )
                for row in db.execute(
                    "SELECT rowid, id, lang, source, reviewed, has_image, meals, translated_from FROM recipes"
                )
            ]
        finally:
            db.close()
        _entries = (path, found)
        return found


def forget() -> None:
    """Read the index anew (tests that switch the catalogue)."""
    global _entries
    with _lock:
        _entries = None
    store.reset()


def _visible(reviewed: bool) -> bool:
    return reviewed or catalog_drafts_enabled()


def _hidden(language: str) -> set[str]:
    """A recipe and its translation are one recipe: a German household sees the translation, any
    other the original."""
    hidden = set()
    for entry in _all():
        if entry.translated_from is not None:
            hidden.add(entry.translated_from if language == entry.lang else entry.id)
    return hidden


def _load(db: sqlite3.Connection, ids: list[str]) -> dict[str, dict]:
    if not ids:
        return {}
    marks = ",".join("?" * len(ids))
    rows = db.execute(f"SELECT id, data FROM recipes WHERE id IN ({marks})", ids)
    return {row["id"]: json.loads(row["data"]) for row in rows}


def get(catalog_id: str) -> dict:
    """One recipe as the catalogue has it; 404 catalog_not_found if there is none (or it is an unreviewed draft)."""
    if not _CATALOG_ID.match(catalog_id):
        raise _not_found()
    db = _connect()
    try:
        recipe = _load(db, [catalog_id]).get(catalog_id)
    finally:
        db.close()
    if recipe is None or not _visible(recipe.get("reviewed", True)):
        raise _not_found()
    return recipe


# ---------- What the household has, has saved, and does not want ----------


def _saved(ctx: GroupContext) -> dict[str, int]:
    """Catalogue id -> the household's recipe saved from it. A recipe and its translation count as one."""
    rows = ctx.db.execute(
        select(Recipe.catalog_id, Recipe.id).where(Recipe.group_id == ctx.group.id, Recipe.catalog_id.is_not(None))
    )
    saved = {catalog_id: recipe_id for catalog_id, recipe_id in rows}
    if saved and catalog_enabled():
        for entry in _all():
            if entry.translated_from is None:
                continue
            if entry.id in saved:
                saved.setdefault(entry.translated_from, saved[entry.id])
            elif entry.translated_from in saved:
                saved[entry.id] = saved[entry.translated_from]
    return saved


def _dismissed(ctx: GroupContext) -> set[str]:
    return set(ctx.db.scalars(select(CatalogDismissal.catalog_id).where(CatalogDismissal.group_id == ctx.group.id)))


def _pantry(ctx: GroupContext) -> tuple[frozenset[str], tuple[str, ...]]:
    """Name keys of what is in the pantry now: single words, and names of several words."""
    keys = set(
        ctx.db.scalars(
            select(Product.name_key)
            .where(Product.group_id == ctx.group.id, Product.leftover_recipe_id.is_(None))
            .where(Product.id.in_(select(StockEntry.product_id).where(StockEntry.group_id == ctx.group.id)))
        )
    )
    words = frozenset(_stem(key) for key in keys if " " not in key)
    phrases = tuple(f" {key} " for key in keys if " " in key)
    return words, phrases


_ENDINGS = ("en", "er", "es", "n", "e", "s")


def _stem(word: str) -> str:
    """One and many alike: "Karotten" and "Karotte", "Eier" and "Ei", "onions" and "onion"."""
    for ending in _ENDINGS:
        if word.endswith(ending) and len(word) - len(ending) >= 2:
            return word[: -len(ending)]
    return word


def _stems(text: str) -> frozenset[str]:
    return frozenset(_stem(word) for word in re.findall(r"\w+", text))


_STAPLE_STEMS = frozenset(_stem(word) for staple in STAPLES for word in staple.split())


def _counted(line: tuple[str, tuple[str, ...], frozenset[str]]) -> bool:
    key, _, words = line
    return key not in STAPLES and not words <= _STAPLE_STEMS


def _has(line, words: frozenset[str], phrases: tuple[str, ...]) -> bool:
    key, _, line_words = line
    if line_words & words:
        return True
    padded = f" {key} "
    return any(phrase in padded for phrase in phrases)


def _jitter(seed: str, catalog_id: str) -> float:
    """0..1, the same for a household and recipe all day, different the next."""
    digest = hashlib.blake2b(f"{seed}/{catalog_id}".encode(), digest_size=4).digest()
    return int.from_bytes(digest) / 2**32


# ---------- Cards ----------


def _minutes(recipe: dict) -> int | None:
    total = (recipe.get("prep_minutes") or 0) + (recipe.get("cook_minutes") or 0)
    return total or None


def _card(recipe: dict, saved: dict[str, int], have: tuple[int, int] | None, tastes: list[dict]) -> dict:
    return {
        "id": recipe["id"],
        "title": recipe["title"],
        "lang": recipe["lang"],
        "source": recipe["source"],
        "servings": recipe.get("servings"),
        "minutes": _minutes(recipe),
        "tags": recipe.get("tags", []),
        "meals": recipe.get("meals", []),
        "translated": recipe.get("translated_from") is not None,
        "image": bool(recipe.get("image")) and catalog_images_enabled(),
        "reviewed": recipe.get("reviewed", True),
        "have": have[0] if have else None,
        "of": have[1] if have else None,
        "tastes": tastes,
        "saved_recipe_id": saved.get(recipe["id"]),
    }


def _have(entry: _Entry, words: frozenset[str], phrases: tuple[str, ...]) -> tuple[int, int]:
    counted = [line for line in entry.lines if _counted(line)]
    return sum(1 for line in counted if _has(line, words, phrases)), len(counted)


def read(ctx: GroupContext, catalog_id: str) -> dict:
    """A recipe with everything the preview shows and the form is filled with."""
    recipe = get(catalog_id)
    entry = next((entry for entry in _all() if entry.id == catalog_id), None)
    words, phrases = _pantry(ctx)
    have = _have(entry, words, phrases) if entry else None
    tastes = taste_service.name_conflicts(ctx, {catalog_id: store.ingredient_lines(recipe)})
    image = recipe.get("image") if catalog_images_enabled() else None
    return {
        **_card(recipe, _saved(ctx), have, tastes.get(catalog_id, [])),
        "description": recipe.get("description"),
        "ingredients": recipe["ingredients"],
        "steps": recipe["steps"],
        "notes": recipe.get("notes"),
        "prep_ahead": recipe.get("prep_ahead"),
        "prep_minutes": recipe.get("prep_minutes"),
        "cook_minutes": recipe.get("cook_minutes"),
        "url": recipe.get("url"),
        "license": recipe["license"],
        "license_url": recipe.get("license_url"),
        "credit": recipe.get("credit"),
        "note": recipe.get("note"),
        "image_credit": (
            {
                "credit": image.get("credit"),
                "license": image.get("license"),
                "license_url": image.get("license_url"),
                "page": image.get("page"),
            }
            if image
            else None
        ),
        "dismissed": catalog_id in _dismissed(ctx),
    }


# ---------- Search ----------


def _match(query: str) -> str | None:
    """The words of a search as an FTS5 query: every word, each also as the start of a word."""
    words = re.findall(r"\w+", query.casefold())[:MAX_QUERY_WORDS]
    return " ".join(f'"{word}"*' for word in words) or None


def _meal_filter(meal: str | None) -> str:
    return "" if meal is None else f" AND (' ' || recipes.meals || ' ') LIKE '% {meal} %'"


def search(ctx: GroupContext, query: str, lang: str | None, offset: int = 0, meal: str | None = None) -> dict:
    """Words of the title, the ingredients and the tags; ``meal`` (breakfast, main, snack) only what suits it."""
    match = _match(query)
    if match is None:
        return {"recipes": [], "more": False}
    hidden = _hidden(ctx.group.language)
    db = _connect()
    try:
        sql = (
            "SELECT recipes.id, recipes.reviewed FROM search JOIN recipes ON recipes.rowid = search.rowid"
            " WHERE search MATCH ?"
        )
        params: list = [match]
        if lang:
            sql += " AND recipes.lang = ?"
            params.append(lang)
        if not catalog_drafts_enabled():
            sql += " AND recipes.reviewed = 1"
        sql += _meal_filter(meal)
        sql += " ORDER BY bm25(search, 10.0, 2.0, 3.0)"
        # The hidden half of a translated pair is skipped here, so that pages stay full
        rows = (row["id"] for row in db.execute(sql, params))
        ids = [catalog_id for catalog_id in rows if catalog_id not in hidden][offset : offset + PAGE + 1]
        recipes = _load(db, ids[:PAGE])
    finally:
        db.close()
    return {"recipes": _cards(ctx, [recipes[i] for i in ids[:PAGE] if i in recipes]), "more": len(ids) > PAGE}


def _cards(ctx: GroupContext, recipes: list[dict]) -> list[dict]:
    by_id = {entry.id: entry for entry in _all()}
    words, phrases = _pantry(ctx)
    tastes = taste_service.name_conflicts(
        ctx, {r["id"]: [line[:2] for line in by_id[r["id"]].lines] for r in recipes if r["id"] in by_id}
    )
    saved = _saved(ctx)
    return [
        _card(
            recipe,
            saved,
            _have(by_id[recipe["id"]], words, phrases) if recipe["id"] in by_id else None,
            tastes.get(recipe["id"], []),
        )
        for recipe in recipes
    ]


# ---------- Suggestions ----------


def suggestions(ctx: GroupContext, today: date, offset: int = 0, meal: str | None = None) -> dict:
    """What suits the household today: best first, a page at a time; ``meal`` only what suits that meal."""
    if not catalog_enabled():
        raise _off()
    entries = [entry for entry in _all() if _visible(entry.reviewed) and (meal is None or meal in entry.meals)]
    left_out = set(_saved(ctx)) | _dismissed(ctx) | _hidden(ctx.group.language)
    entries = [entry for entry in entries if entry.id not in left_out]
    tastes = taste_service.name_conflicts(ctx, {entry.id: [line[:2] for line in entry.lines] for entry in entries})
    words, phrases = _pantry(ctx)
    language = ctx.group.language
    seed = f"{today.isoformat()}/{ctx.group.id}"
    images = catalog_images_enabled()
    scored = []
    for entry in entries:
        found = tastes.get(entry.id, [])
        if any(person["level"] == LEVEL_ALLERGY for person in found):
            continue
        have, of = _have(entry, words, phrases)
        score = 2.5 * _jitter(seed, entry.id)
        if of:
            score += 3.0 * have / of + 0.25 * min(have, 6)
        score -= 1.5 * len(found)
        score += 1.0 if entry.lang == language else 0.0
        score += 0.6 if entry.has_image and images else 0.0
        score += 0.6 if entry.source == "own" else 0.0
        scored.append((-score, entry.id))
    scored.sort()
    page = [catalog_id for _, catalog_id in scored[offset : offset + PAGE]]
    db = _connect()
    try:
        recipes = _load(db, page)
    finally:
        db.close()
    return {"recipes": _cards(ctx, [recipes[i] for i in page if i in recipes]), "more": len(scored) > offset + PAGE}


# ---------- Not for us ----------


def dismiss(ctx: GroupContext, catalog_id: str) -> None:
    get(catalog_id)
    if catalog_id not in _dismissed(ctx):
        ctx.db.add(CatalogDismissal(group_id=ctx.group.id, catalog_id=catalog_id))
        ctx.db.commit()


def undismiss(ctx: GroupContext, catalog_id: str) -> None:
    row = ctx.db.scalar(
        select(CatalogDismissal).where(
            CatalogDismissal.group_id == ctx.group.id, CatalogDismissal.catalog_id == catalog_id
        )
    )
    if row is not None:
        ctx.db.delete(row)
        ctx.db.commit()


# ---------- Pictures ----------


def _cache_dir() -> Path:
    return get_photos_dir() / ".catalog"


def image(ctx: GroupContext, catalog_id: str, small: bool) -> Path:
    """The recipe's picture as a file on this server: fetched from Commons once, then kept."""
    if not catalog_images_enabled():
        raise _not_found()
    recipe = get(catalog_id)
    picture = recipe.get("image")
    if not picture or not str(picture.get("url", "")).startswith(IMAGE_HOSTS):
        raise _not_found()
    folder = _cache_dir()
    stem = hashlib.sha256(picture["url"].encode()).hexdigest()[:32]
    target = folder / f"{stem}{'-small' if small else ''}.jpg"
    if target.is_file():
        return target
    key = str(ctx.group.id)
    image_limiter.check(key, "-")
    image_limiter.record_failure(key, "-")  # counts every fetch
    from app import __version__
    from app.config import APP_NAME

    fetched = safe_fetch.fetch(
        picture["url"],
        max_bytes=IMAGE_MAX_BYTES,
        accept="image/*",
        user_agent=f"{APP_NAME}/{__version__} (self-hosted recipe app)",
    )
    try:
        photo, thumb, _, _ = photo_image.normalise(fetched.body)
    except photo_image.InvalidImage:
        logger.info("catalogue picture of %s is no usable image", catalog_id)
        raise _not_found() from None
    folder.mkdir(parents=True, exist_ok=True)
    for path, data in ((folder / f"{stem}.jpg", photo), (folder / f"{stem}-small.jpg", thumb)):
        temporary = path.with_suffix(".tmp")
        temporary.write_bytes(data)
        temporary.replace(path)
    return target


def image_bytes(ctx: GroupContext, catalog_id: str) -> tuple[bytes, dict]:
    """The picture to keep with a saved recipe, and its credit."""
    path = image(ctx, catalog_id, small=False)
    picture = get(catalog_id)["image"]
    return path.read_bytes(), picture
