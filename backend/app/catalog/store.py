"""The catalogue as a read-only SQLite file: recipes as JSON, a full-text index, and what each
recipe is made of (ingredient names and their food groups) for suggestions.

The image builds the file once (``python -m app.cli.catalog index``). Elsewhere (development,
tests) it is built on first use into a temporary directory from ``app/data/catalog.jsonl.gz``.
"""

import gzip
import json
import os
import sqlite3
import tempfile
import threading
from collections.abc import Iterable, Iterator
from pathlib import Path

from app.services import food_groups
from app.services.ingredient_parser import name_key, parse_line
from app.services.unit_catalog import BY_ALIAS

DATA = Path(__file__).resolve().parent.parent / "data" / "catalog.jsonl.gz"
SCHEMA_VERSION = 2


def read_jsonl(path: Path) -> Iterator[dict]:
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as source:
        for line in source:
            if line.strip():
                yield json.loads(line)


def ingredient_names(recipe: dict) -> list[str]:
    """The products a recipe's lines name, the way the household's lines would be read."""
    return [name for name, _ in ingredient_lines(recipe)]


def ingredient_lines(recipe: dict) -> list[tuple[str, tuple[str, ...]]]:
    """(product name, food groups) per line. The groups are read from the whole line, note
    included ("Huhn, Lamm oder anderes Fleisch"): an allergy is better warned about too often."""
    found: dict[str, tuple[str, set[str]]] = {}
    for line in recipe.get("ingredients", []):
        parsed = parse_line(line["text"], lambda key: key in BY_ALIAS)
        if not parsed.name:
            continue
        groups = food_groups.suggest(f"{parsed.name} {parsed.note or ''}")
        name, known = found.setdefault(name_key(parsed.name), (parsed.name, set()))
        known.update(groups)
    order = food_groups.ORDER
    return [(name, tuple(sorted(groups, key=order.index))) for name, groups in found.values()]


def build(recipes: Iterable[dict], path: Path) -> int:
    """Write the index; returns how many recipes it holds."""
    path.unlink(missing_ok=True)
    db = sqlite3.connect(path)
    try:
        db.executescript(
            """
            PRAGMA journal_mode = OFF;
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE recipes (
                rowid INTEGER PRIMARY KEY,
                id TEXT NOT NULL UNIQUE,
                lang TEXT NOT NULL,
                source TEXT NOT NULL,
                reviewed INTEGER NOT NULL,
                has_image INTEGER NOT NULL,
                -- breakfast, main, snack, separated by spaces
                meals TEXT NOT NULL,
                -- A translation: the id of the recipe it translates
                translated_from TEXT,
                data TEXT NOT NULL
            );
            CREATE TABLE ingredients (
                recipe INTEGER NOT NULL,
                name_key TEXT NOT NULL,
                groups TEXT NOT NULL
            );
            CREATE INDEX ix_ingredients_recipe ON ingredients (recipe);
            CREATE VIRTUAL TABLE search USING fts5 (
                title, ingredients, tags, tokenize = 'unicode61 remove_diacritics 2'
            );
            """
        )
        count = 0
        for recipe in recipes:
            lines = ingredient_lines(recipe)
            cursor = db.execute(
                "INSERT INTO recipes (id, lang, source, reviewed, has_image, meals, translated_from, data)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    recipe["id"],
                    recipe["lang"],
                    recipe["source"],
                    int(recipe.get("reviewed", True)),
                    int(bool(recipe.get("image"))),
                    " ".join(recipe.get("meals") or []),
                    recipe.get("translated_from"),
                    json.dumps(recipe, ensure_ascii=False),
                ),
            )
            rowid = cursor.lastrowid
            db.executemany(
                "INSERT INTO ingredients (recipe, name_key, groups) VALUES (?, ?, ?)",
                [(rowid, name_key(name), " ".join(groups)) for name, groups in lines],
            )
            db.execute(
                "INSERT INTO search (rowid, title, ingredients, tags) VALUES (?, ?, ?, ?)",
                (rowid, recipe["title"], " ".join(name for name, _ in lines), " ".join(recipe.get("tags", []))),
            )
            count += 1
        db.execute("INSERT INTO meta VALUES ('schema', ?), ('recipes', ?)", (str(SCHEMA_VERSION), str(count)))
        db.commit()
    finally:
        db.close()
    return count


_lock = threading.Lock()
# Data file -> the index built from it in this process
_built: dict[Path, Path] = {}


def path() -> Path:
    """The index file: CATALOG_INDEX if set (the image), else one built from the data on first use."""
    if configured := os.getenv("CATALOG_INDEX", "").strip():
        return Path(configured)
    data = Path(os.getenv("CATALOG_DATA", "").strip() or DATA)
    with _lock:
        built = _built.get(data)
        if built is None or not built.exists():
            built = Path(tempfile.mkdtemp(prefix="catalog-")) / "catalog.sqlite"
            build(read_jsonl(data) if data.exists() else [], built)
            _built[data] = built
        return built


def reset() -> None:
    """Forget the indexes built in this process."""
    with _lock:
        _built.clear()


def connect() -> sqlite3.Connection:
    db = sqlite3.connect(f"file:{path()}?mode=ro", uri=True, check_same_thread=False)
    db.row_factory = sqlite3.Row
    return db
