"""Prepare the recipe catalogue. Run by hand on a developer machine, never in the image or in CI.

python -m app.cli.catalog fetch ../../kochma-katalog-roh     # Wikibooks pages and image licences
python -m app.cli.catalog build ../../kochma-katalog-roh     # parse, check, write app/data/catalog.jsonl.gz
python -m app.cli.catalog index app/data/catalog.jsonl.gz /app/catalog.sqlite   # done by the Dockerfile

``fetch`` asks the MediaWiki API politely (one request at a time, a pause between them, a
descriptive User-Agent) and keeps the raw wikitext outside the repository.
"""

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

from app import __version__
from app.config import APP_NAME

USER_AGENT = f"{APP_NAME}-catalog/{__version__} (open-source recipe app; builds an offline recipe catalogue)"
PAUSE = 1.0
BATCH = 50

# Where the recipes of each Wikibooks are, and how a page is listed
SOURCES = {
    "de": {
        "api": "https://de.wikibooks.org/w/api.php",
        "generator": {
            "generator": "categorymembers",
            "gcmtitle": "Kategorie:Kochbuch/ Alle Rezepte",
            "gcmnamespace": "0",
            "gcmlimit": str(BATCH),
        },
    },
    "en": {
        "api": "https://en.wikibooks.org/w/api.php",
        "generator": {
            "generator": "embeddedin",
            "geititle": "Template:Recipe summary",
            "geinamespace": "102",
            "geilimit": str(BATCH),
        },
    },
}
DATA = Path(__file__).resolve().parent.parent / "data" / "catalog.jsonl.gz"
# The project's own recipes, one TOML file each (see catalog/README.md)
OWN = Path(__file__).resolve().parents[3] / "catalog" / "own"
# German translations of English recipes, one TOML file each (see catalog/README.md)
TRANSLATED = Path(__file__).resolve().parents[3] / "catalog" / "translations" / "de"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
THUMB_WIDTH = 800


def _get(client: httpx.Client, url: str, params: dict) -> dict:
    for attempt in range(5):
        response = client.get(url, params={**params, "format": "json", "formatversion": "2", "maxlag": "5"})
        if response.status_code == 200:
            data = response.json()
            if data.get("error", {}).get("code") != "maxlag":
                if "error" in data:
                    raise RuntimeError(f"{url}: {data['error']}")
                time.sleep(PAUSE)
                return data
        wait = int(response.headers.get("retry-after", "5")) * (attempt + 1)
        print(f"  waiting {wait} s ({response.status_code})", file=sys.stderr)
        time.sleep(wait)
    raise RuntimeError(f"{url}: no answer after 5 tries")


def fetch_pages(client: httpx.Client, lang: str) -> list[dict]:
    source = SOURCES[lang]
    params = {
        "action": "query",
        **source["generator"],
        "prop": "revisions|categories",
        "rvprop": "ids|timestamp|content",
        "rvslots": "main",
        "cllimit": "max",
        "clshow": "!hidden",
    }
    pages: dict[int, dict] = {}
    cont: dict = {}
    while True:
        data = _get(client, source["api"], {**params, **cont})
        for page in data.get("query", {}).get("pages", []):
            entry = pages.setdefault(page["pageid"], {"pageid": page["pageid"], "title": page["title"]})
            if page.get("revisions"):
                revision = page["revisions"][0]
                entry["revid"] = revision["revid"]
                entry["timestamp"] = revision["timestamp"]
                entry["content"] = revision["slots"]["main"]["content"]
            if page.get("categories"):
                entry.setdefault("categories", []).extend(c["title"] for c in page["categories"])
        print(f"  {lang}: {len(pages)} pages", file=sys.stderr)
        if "continue" not in data:
            break
        cont = data["continue"]
    return sorted(pages.values(), key=lambda page: page["pageid"])


def fetch_images(client: httpx.Client, names: list[str]) -> dict[str, dict]:
    """Licence, author and a thumbnail of each Commons file; files elsewhere are left out."""
    found: dict[str, dict] = {}
    for start in range(0, len(names), BATCH):
        titles = "|".join(f"File:{name}" for name in names[start : start + BATCH])
        data = _get(
            client,
            COMMONS_API,
            {
                "action": "query",
                "titles": titles,
                "prop": "imageinfo",
                "iiprop": "url|extmetadata",
                "iiurlwidth": str(THUMB_WIDTH),
                "iiextmetadatafilter": "LicenseShortName|LicenseUrl|Artist|Credit|AttributionRequired|UsageTerms",
            },
        )
        normalized = {n["to"]: n["from"] for n in data["query"].get("normalized", [])}
        for page in data["query"].get("pages", []):
            info = (page.get("imageinfo") or [None])[0]
            if not info:
                continue
            title = normalized.get(page["title"], page["title"])
            meta = {key: value.get("value") for key, value in (info.get("extmetadata") or {}).items()}
            found[title.removeprefix("File:")] = {
                "page": info.get("descriptionurl"),
                "thumb": info.get("thumburl"),
                "width": info.get("thumbwidth"),
                "height": info.get("thumbheight"),
                "license": meta.get("LicenseShortName"),
                "license_url": meta.get("LicenseUrl"),
                "artist": meta.get("Artist"),
                "credit": meta.get("Credit"),
                "attribution_required": meta.get("AttributionRequired"),
            }
        print(f"  images: {min(start + BATCH, len(names))}/{len(names)}", file=sys.stderr)
    return found


def _write_jsonl(path: Path, rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row, ensure_ascii=False) + "\n")


def _read_jsonl(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as source:
        return [json.loads(line) for line in source if line.strip()]


def cmd_fetch(raw: Path, langs: list[str]) -> None:
    from app.catalog import wikitext

    raw.mkdir(parents=True, exist_ok=True)
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True) as client:
        names: set[str] = set()
        for lang in langs:
            pages = fetch_pages(client, lang)
            _write_jsonl(raw / f"{lang}.jsonl", pages)
            for page in pages:
                if name := wikitext.image_name(page.get("content", ""), lang):
                    names.add(name)
        images_path = raw / "images.json"
        images = json.loads(images_path.read_text(encoding="utf-8")) if images_path.exists() else {}
        missing = sorted(name for name in names if name not in images)
        images.update(fetch_images(client, missing))
        images_path.write_text(json.dumps(images, ensure_ascii=False, indent=1), encoding="utf-8")


def cmd_build(raw: Path, out: Path, own: Path, translated: Path = TRANSLATED) -> None:
    from app.catalog import build

    recipes, report = build.collect(raw, own, translated)
    build.write(recipes, out)
    print(build.report_text(report))
    print(f"{len(recipes)} recipes -> {out} ({out.stat().st_size // 1024} KB)")


def cmd_index(data: Path, target: Path) -> None:
    from app.catalog import store

    count = store.build(store.read_jsonl(data), target)
    print(f"{count} recipes -> {target}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli.catalog")
    sub = parser.add_subparsers(dest="command", required=True)
    fetch = sub.add_parser("fetch", help="download Wikibooks recipes and image licences")
    fetch.add_argument("raw", type=Path)
    fetch.add_argument("--lang", action="append", choices=sorted(SOURCES))
    build = sub.add_parser("build", help="parse what was fetched and the own recipes into the catalogue")
    build.add_argument("raw", type=Path)
    build.add_argument("--out", type=Path, default=DATA)
    build.add_argument("--own", type=Path, default=OWN)
    index = sub.add_parser("index", help="the search index of the image")
    index.add_argument("data", type=Path)
    index.add_argument("target", type=Path)
    args = parser.parse_args(argv)
    if args.command == "fetch":
        cmd_fetch(args.raw, args.lang or sorted(SOURCES))
    elif args.command == "build":
        cmd_build(args.raw, args.out, args.own)
    elif args.command == "index":
        cmd_index(args.data, args.target)
    return 0


if __name__ == "__main__":
    sys.exit(main())
