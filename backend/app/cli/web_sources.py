"""Read one site of WEB_SOURCES (or of the app's list) and show what the recipes page would link to.

python -m app.cli.web_sources list
python -m app.cli.web_sources fetch chefkoch
python -m app.cli.web_sources fetch zuckerjagdwurst --titles 3
docker compose exec app python -m app.cli.web_sources fetch "Meine Seite=https://example.org/feed.xml"

Nothing is saved. --titles N also reads the titles of the first N pages of a sitemap, as the
server does a few at a time.
"""

import argparse
import sys

from app.config import ConfigError
from app.errors import AppError
from app.services import web_sources


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="the sites the app knows")
    fetch = commands.add_parser("fetch", help="read one site and show its recipe links")
    fetch.add_argument("site", help="a key of the list, or Name=https://… (a feed or a sitemap)")
    fetch.add_argument("--titles", type=int, default=0, help="read the titles of this many sitemap pages")
    fetch.add_argument("--limit", type=int, default=15, help="show this many links")
    args = parser.parse_args(argv)

    if args.command == "list":
        for source in web_sources.REGISTRY.values():
            print(f"{source.key:20} {source.kind:8} {source.language or '-':3} {source.url}")
        return 0
    try:
        (source,) = web_sources.parse_setting(args.site)
    except (ConfigError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 2
    try:
        fetched = web_sources._fetch(source.url, web_sources.MAX_DOCUMENT_BYTES, web_sources.FEED_ACCEPT)
        kind, found = web_sources.parse(fetched.body)
    except (AppError, web_sources.Unreadable) as exc:
        print(f"{source.key}: {getattr(exc, 'detail', exc)}", file=sys.stderr)
        return 1
    recipes = web_sources.recipes_of(source, found)
    print(f"{source.name}: a {kind} with {len(found)} entries, {len(recipes)} of them recipes")
    for index, item in enumerate(recipes[: args.limit]):
        title = item.title
        if item.from_address and index < args.titles:
            try:
                page = web_sources._fetch(item.url, web_sources.MAX_PAGE_BYTES, "text/html")
                title = web_sources.page_title(page.body, source.name, item.url) or title
            except AppError as exc:
                title = f"{title} (page: {exc.detail['message']})"
        date = item.published.strftime("%Y-%m-%d") if item.published else "          "
        print(f"  {date}  {title}\n              {item.url}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
