"""ASGI entry point: the API under /api plus the built frontend from FRONTEND_DIST.

Run with: uvicorn app.web:application
"""

import asyncio
import logging
import mimetypes
import os
import re
from contextlib import asynccontextmanager
from html import escape
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.responses import HTMLResponse
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

from app import config
from app.db.database import SessionLocal, get_db
from app.errors import AppError
from app.main import app as api
from app.middleware.security_headers import add_security_headers
from app.services import (
    demo_service,
    inactive_accounts,
    notification_service,
    photo_store,
    setup_service,
    share_service,
    staple_service,
    web_sources,
)
from app.services.background import ThreadRuns

if not logging.getLogger().handlers:
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(levelname)s:     %(name)s %(message)s",
    )
logger = logging.getLogger("app")


class HideKeys(logging.Filter):
    """A key in an address (the calendar feed's ?key=) stays out of the access log."""

    _KEY = re.compile(r"([?&]key=)[^&\s]+")

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, tuple):
            record.args = tuple(self._KEY.sub(r"\1…", arg) if isinstance(arg, str) else arg for arg in record.args)
        return True


logging.getLogger("uvicorn.access").addFilter(HideKeys())

mimetypes.add_type("application/manifest+json", ".webmanifest")
# Not in the table of the slim image
mimetypes.add_type("font/woff2", ".woff2")

# Files that must always be revalidated so updates (service worker!) reach clients
NO_CACHE_FILES = {
    "index.html",
    "sw.js",
    "push-sw.js",
    "registerSW.js",
    "manifest.webmanifest",
    "manifest.de.webmanifest",
}
LONG_CACHE = "public, max-age=31536000, immutable"
ICON_CACHE = "public, max-age=604800"


class SpaStaticFiles(StaticFiles):
    """Static frontend with client-side routing: unknown pages fall back to index.html."""

    async def get_response(self, path: str, scope: Scope):
        served = path
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or self._looks_like_file(path):
                raise
            served = "index.html"
            response = await super().get_response(served, scope)
        name = Path(served).name or "index.html"
        if path in ("", ".") or name in NO_CACHE_FILES:
            response.headers["Cache-Control"] = "no-cache"
        elif served.startswith("assets/"):
            response.headers["Cache-Control"] = LONG_CACHE
        else:
            response.headers["Cache-Control"] = ICON_CACHE
        return response

    @staticmethod
    def _looks_like_file(path: str) -> bool:
        # Missing assets stay 404 instead of returning HTML with status 200
        return path.startswith("assets/") or "." in Path(path).name


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        config.validate()
    except config.ConfigError as exc:
        logger.error("Configuration error: %s", exc)
        raise
    demo = start_demo()
    announce_setup_token()
    reminders = asyncio.create_task(remind()) if config.push_enabled() else None
    cleanup = asyncio.create_task(delete_inactive()) if config.get_inactive_delete_months() else None
    sweep = asyncio.create_task(sweep_photos())
    links = asyncio.create_task(read_web_sources()) if web_sources.enabled() else None
    staples = asyncio.create_task(list_staples())
    try:
        yield
    finally:
        for task in (reminders, cleanup, sweep, links, staples):
            if task is not None:
                task.cancel()
        if demo is not None:
            await demo.stop()
        # A round that is busy (e.g. deleting an account) finishes instead of stopping halfway
        await asyncio.gather(
            *(runs.wait() for runs in (REMINDER_RUNS, INACTIVE_RUNS, SWEEP_RUNS, WEB_RUNS, STAPLE_RUNS))
        )


# Reminders by Web Push: one round a minute, in a thread so requests never wait for it.
# Exactly one instance runs (SQLite), so there is no second loop to coordinate with.
REMINDER_INTERVAL_SECONDS = 60
REMINDER_RUNS = ThreadRuns("reminder")


async def remind() -> None:
    while True:
        await asyncio.sleep(REMINDER_INTERVAL_SECONDS)
        try:
            await REMINDER_RUNS.run(notification_service.run_scheduled)
        except OperationalError:
            logger.warning("Reminders skipped: database not ready")
        except Exception:
            logger.exception("Reminders failed")


# What is bought regularly goes on the shopping lists on its day: a look every ten minutes
STAPLE_FIRST_DELAY_SECONDS = 60
STAPLE_INTERVAL_SECONDS = 10 * 60
STAPLE_RUNS = ThreadRuns("regular purchases")


async def list_staples() -> None:
    await asyncio.sleep(STAPLE_FIRST_DELAY_SECONDS)
    while True:
        try:
            await STAPLE_RUNS.run(lambda: staple_service.run_scheduled(SessionLocal))
        except OperationalError:
            logger.warning("Regular purchases skipped: database not ready")
        except Exception:
            logger.exception("Regular purchases failed")
        await asyncio.sleep(STAPLE_INTERVAL_SECONDS)


# INACTIVE_DELETE_MONTHS: warn and delete unused accounts, once an hour (first round after
# a few minutes, so a restart loop never runs it in quick succession)
INACTIVE_FIRST_DELAY_SECONDS = 5 * 60
INACTIVE_INTERVAL_SECONDS = 60 * 60
INACTIVE_RUNS = ThreadRuns("inactive accounts")


async def delete_inactive() -> None:
    await asyncio.sleep(INACTIVE_FIRST_DELAY_SECONDS)
    while True:
        try:
            await INACTIVE_RUNS.run(lambda: inactive_accounts.run_scheduled(SessionLocal))
        except OperationalError:
            logger.warning("Inactive accounts skipped: database not ready")
        except Exception:
            logger.exception("Deleting inactive accounts failed")
        await asyncio.sleep(INACTIVE_INTERVAL_SECONDS)


# Links to recipes on other sites (WEB_SOURCES): every half hour, the sources that are due
# (feeds every few hours, sitemaps once a day) and a few titles of each sitemap
WEB_FIRST_DELAY_SECONDS = 2 * 60
WEB_INTERVAL_SECONDS = 30 * 60
WEB_RUNS = ThreadRuns("web sources")


async def read_web_sources() -> None:
    await asyncio.sleep(WEB_FIRST_DELAY_SECONDS)
    while True:
        try:
            await WEB_RUNS.run(lambda: web_sources.run_scheduled(SessionLocal))
        except OperationalError:
            logger.warning("Web sources skipped: database not ready")
        except Exception:
            logger.exception("Reading web sources failed")
        await asyncio.sleep(WEB_INTERVAL_SECONDS)


# Photo files without a database row (left by a crash between writing and committing), once an hour
SWEEP_FIRST_DELAY_SECONDS = 10 * 60
SWEEP_INTERVAL_SECONDS = 60 * 60
SWEEP_RUNS = ThreadRuns("photo cleanup")


async def sweep_photos() -> None:
    await asyncio.sleep(SWEEP_FIRST_DELAY_SECONDS)
    while True:
        try:
            await SWEEP_RUNS.run(lambda: photo_store.run_sweep(SessionLocal))
        except OperationalError:
            logger.warning("Photo cleanup skipped: database not ready")
        except Exception:
            logger.exception("Photo cleanup failed")
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)


def start_demo() -> demo_service.DemoResetScheduler | None:
    """DEMO_MODE: the sample data now (the start fails on a database with other accounts), then every
    full hour."""
    if not config.demo_mode():
        return None
    db = SessionLocal()
    try:
        demo_service.reset(db)
    except config.ConfigError as exc:
        logger.error("Configuration error: %s", exc)
        raise
    finally:
        db.close()
    scheduler = demo_service.DemoResetScheduler(SessionLocal)
    scheduler.start()
    return scheduler


def announce_setup_token() -> None:
    db = SessionLocal()
    try:
        needed = setup_service.needs_setup(db)
    except OperationalError:
        logger.warning("Database not migrated yet; run 'alembic upgrade head'")
        return
    finally:
        db.close()
    if not needed:
        return
    token = setup_service.issue_token()
    banner = "=" * 72
    logger.warning(
        "\n%s\nNo account exists yet. Open %s/setup and enter this setup token:\n\n    %s\n\n"
        "The token is valid until the first account is created (a restart issues a new one).\n%s",
        banner,
        config.get_public_url(),
        token,
        banner,
    )


_TITLE = re.compile(r"<title>[^<]*</title>")
_TOKEN = re.compile(share_service.TOKEN_PATTERN)


def shared_page(index: Path):
    """The page behind the link of a shared recipe (/s/<token>): the app's own page, with the
    recipe written into its head as schema.org data. A person sees the recipe once the app has
    started; a recipe app that is given the address reads it from the data without running
    anything. An address that leads nowhere gets the same page with 404, and the app says so."""

    def page(token: str, db: Session = Depends(get_db)) -> HTMLResponse:
        html = index.read_text(encoding="utf-8")
        head = '<meta name="robots" content="noindex, nofollow">'
        found = False
        if _TOKEN.fullmatch(token):
            try:
                recipe = share_service.find(db, token)
            except AppError:
                pass
            else:
                found = True
                title = f"<title>{escape(recipe.title)} · {escape(config.APP_NAME)}</title>"
                html = _TITLE.sub(lambda _: title, html, count=1)
                head += share_service.head_of(recipe, token)
        return HTMLResponse(
            html.replace("</head>", f"{head}</head>", 1),
            status_code=200 if found else 404,
            headers={
                "Cache-Control": "no-cache",
                "X-Robots-Tag": "noindex, nofollow",
                "Referrer-Policy": "no-referrer",
            },
        )

    return page


def create_application(frontend_dist: Path | None = None) -> FastAPI:
    application = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    application.middleware("http")(add_security_headers)
    application.mount("/api", api)
    if frontend_dist is not None and (frontend_dist / "index.html").is_file():
        application.add_api_route("/s/{token}", shared_page(frontend_dist / "index.html"), methods=["GET"])
        application.mount("/", SpaStaticFiles(directory=frontend_dist, html=True), name="frontend")
    else:
        logger.info("No frontend build found; serving the API only")
    return application


def _default_dist() -> Path | None:
    value = os.getenv("FRONTEND_DIST", "").strip()
    return Path(value) if value else None


application = create_application(_default_dist())
