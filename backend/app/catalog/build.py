"""Put the catalogue together: Wikibooks pages as fetched, their pictures' licences, and the
project's own recipes. Deterministic: the same input gives the same file, byte for byte."""

import gzip
import html
import json
import re
import tomllib
from collections import Counter
from pathlib import Path

from app.catalog import wikitext
from app.services.ingredient_parser import clean

OWN_LICENSE = "CC0 1.0"
OWN_LICENSE_URL = "https://creativecommons.org/publicdomain/zero/1.0/"
# Picture licences the catalogue shows: free to show with a credit
_FREE = re.compile(r"^(?:cc[ -]by(?:[ -]sa)?[ -]\d|cc0|public domain|pd\b|gfdl)", re.IGNORECASE)
_SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
_ORIGINAL = re.compile(r"^wb-en-\d{1,12}$")
MEAL_KINDS = ("breakfast", "main", "snack")
# Saved from a translation: what the licence asks to say was changed
TRANSLATED_NOTE = "Aus dem Englischen übersetzt"


def _meals(values, name: str) -> list[str]:
    meals = list(values or [])
    if any(meal not in MEAL_KINDS for meal in meals):
        raise ValueError(f"{name}: meals are {', '.join(MEAL_KINDS)}")
    return [meal for meal in MEAL_KINDS if meal in meals]


def _lines(values: list[str]) -> list[dict]:
    """Ingredient lines as typed, "# Dough" starting a section."""
    ingredients = []
    section = None
    for line in values:
        if line.startswith("# "):
            section = clean(line[2:])[:80] or None
            continue
        ingredients.append({"text": clean(line)[:300], "section": section})
    return ingredients


def _plain(value: str | None) -> str | None:
    if not value:
        return None
    text = html.unescape(re.sub(r"<[^>]+>", "", value))
    return " ".join(text.split())[:200] or None


def picture(name: str | None, images: dict[str, dict]) -> dict | None:
    """What the recipe shows as its picture, with the credit Commons asks for; None if not free."""
    info = images.get(name or "")
    if not info or not info.get("thumb") or not _FREE.match(info.get("license") or ""):
        return None
    return {
        "url": info["thumb"],
        "page": info.get("page"),
        "license": info["license"][:40],
        "license_url": info.get("license_url"),
        "credit": _plain(info.get("artist")) or _plain(info.get("credit")),
    }


def own_recipe(path: Path) -> dict:
    """One of the project's own recipes (catalog/own/<slug>.toml)."""
    slug = path.stem
    if not _SLUG.match(slug):
        raise ValueError(f"{path.name}: the file name must be lower case words with hyphens")
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    for key in ("title", "lang", "servings", "ingredients", "steps"):
        if key not in data:
            raise ValueError(f"{path.name}: {key} is missing")
    return {
        "id": f"own-{slug}",
        "lang": data["lang"],
        "source": "own",
        "title": clean(data["title"])[:160],
        "description": (data.get("description") or "").strip() or None,
        "servings": int(data["servings"]),
        "prep_minutes": data.get("prep_minutes"),
        "cook_minutes": data.get("cook_minutes"),
        "tags": [clean(tag) for tag in data.get("tags", [])][:6],
        "meals": _meals(data.get("meals"), path.name),
        "ingredients": _lines(data["ingredients"]),
        "steps": [" ".join(step.split()) for step in data["steps"]],
        "notes": (data.get("notes") or "").strip() or None,
        "prep_ahead": (data.get("prep_ahead") or "").strip() or None,
        "url": None,
        "revision": None,
        "license": OWN_LICENSE,
        "license_url": OWN_LICENSE_URL,
        "credit": None,
        "credit_url": None,
        "image": None,
        "reviewed": bool(data.get("reviewed", False)),
    }


def translation(path: Path, original: dict) -> dict:
    """A German translation of an English Wikibooks recipe (catalog/translations/de/<id>.toml): the
    original's source, licence and picture, in German. CC BY-SA allows it and asks to say so."""
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    for key in ("from", "title", "ingredients", "steps"):
        if key not in data:
            raise ValueError(f"{path.name}: {key} is missing")
    if data["from"] != path.stem or not _ORIGINAL.match(path.stem):
        raise ValueError(f"{path.name}: the file is named after the English recipe it translates (from)")
    recipe = {
        **original,
        "id": f"{original['id']}-de",
        "lang": "de",
        "title": clean(data["title"])[:160],
        "description": (data.get("description") or "").strip() or None,
        "tags": [clean(tag) for tag in data.get("tags", [])][:6],
        "meals": _meals(data.get("meals"), path.name) or original.get("meals", []),
        "ingredients": _lines(data["ingredients"]),
        "steps": [" ".join(step.split()) for step in data["steps"]],
        "notes": (data.get("notes") or "").strip() or None,
        "translated_from": original["id"],
        "translated_revision": data.get("revision"),
        "note": TRANSLATED_NOTE,
    }
    if data.get("servings"):
        recipe["servings"] = int(data["servings"])
    return recipe


def _translations(folder: Path, recipes: list[dict], report: dict) -> list[dict]:
    files = sorted(folder.glob("*.toml")) if folder.exists() else []
    originals = {recipe["id"]: recipe for recipe in recipes if recipe["lang"] == "en"}
    found, stale, missing, lines = [], [], [], []
    for path in files:
        original = originals.get(path.stem)
        if original is None:
            missing.append(path.stem)
            continue
        recipe = translation(path, original)
        if recipe["translated_revision"] != original.get("revision"):
            stale.append(path.stem)
        if len(recipe["ingredients"]) != len(original["ingredients"]) or len(recipe["steps"]) != len(original["steps"]):
            lines.append(
                f"{path.stem} ({len(original['ingredients'])}/{len(original['steps'])} -> "
                f"{len(recipe['ingredients'])}/{len(recipe['steps'])})"
            )
        found.append(recipe)
    report["translated"] = {"kept": len(found), "stale": stale, "missing": missing, "lines": lines}
    return found


def collect(raw: Path, own: Path, translated: Path | None = None) -> tuple[list[dict], dict]:
    images_path = raw / "images.json"
    images = json.loads(images_path.read_text(encoding="utf-8")) if images_path.exists() else {}
    recipes: list[dict] = []
    report: dict = {}
    for lang in ("de", "en"):
        source = raw / f"{lang}.jsonl"
        if not source.exists():
            continue
        skipped: Counter = Counter()
        kept = 0
        with source.open(encoding="utf-8") as lines:
            for line in lines:
                page = json.loads(line)
                try:
                    recipe = wikitext.parse(page, lang)
                except wikitext.Skip as reason:
                    skipped[str(reason)] += 1
                    continue
                recipe["image"] = picture(recipe.pop("image_name"), images)
                recipe["reviewed"] = True
                recipes.append(recipe)
                kept += 1
        report[lang] = {"kept": kept, "skipped": dict(skipped)}
    own_files = sorted(own.glob("*.toml")) if own.exists() else []
    for path in own_files:
        recipes.append(own_recipe(path))
    report["own"] = {"kept": len(own_files)}
    if translated is not None:
        recipes += _translations(translated, recipes, report)
    recipes.sort(key=lambda recipe: recipe["id"])
    report["with_picture"] = sum(1 for recipe in recipes if recipe.get("image"))
    return recipes, report


def write(recipes: list[dict], out: Path) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    body = "".join(json.dumps(recipe, ensure_ascii=False, sort_keys=True) + "\n" for recipe in recipes)
    with open(out, "wb") as target, gzip.GzipFile(fileobj=target, mode="wb", mtime=0, filename="") as packed:
        packed.write(body.encode("utf-8"))


def report_text(report: dict) -> str:
    lines = []
    for lang in ("de", "en"):
        if lang in report:
            skipped = ", ".join(f"{reason} {count}" for reason, count in sorted(report[lang]["skipped"].items()))
            lines.append(f"{lang}: {report[lang]['kept']} kept, skipped: {skipped or 'none'}")
    lines.append(f"own: {report['own']['kept']}")
    if "translated" in report:
        done = report["translated"]
        lines.append(f"translated: {done['kept']}")
        if done["stale"]:
            lines.append(f"  the English page changed since (translate again?): {', '.join(done['stale'])}")
        if done["missing"]:
            lines.append(f"  no such English recipe: {', '.join(done['missing'])}")
        if done["lines"]:
            lines.append(f"  other number of lines/steps than the original: {', '.join(done['lines'])}")
    lines.append(f"with a picture: {report['with_picture']}")
    return "\n".join(lines)
