"""Runtime configuration, read from environment variables.

Only PUBLIC_URL is required in production; everything else has a safe default.
See docs/configuration.md for the full reference.
"""

import json
import logging
import os
from dataclasses import dataclass
from email.utils import parseaddr
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _brand() -> dict[str, str]:
    """The product name has one source for the interface and the server: brand.json at the top
    of the repository (in the image: next to the app package). See docs/renaming.md."""
    here = Path(__file__).resolve()
    for directory in (here.parents[1], here.parents[2]):
        file = directory / "brand.json"
        if file.is_file():
            return json.loads(file.read_text(encoding="utf-8"))
    raise RuntimeError("brand.json not found")


_BRAND = _brand()
APP_NAME = _BRAND["name"]
# File names of exports; lowercase, no spaces
APP_SLUG = _BRAND["slug"]

logger = logging.getLogger(__name__)


class ConfigError(RuntimeError):
    """Raised when the configuration cannot work; the message is shown to the operator."""


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, "").strip() or default


TRUE_VALUES = {"1", "true", "yes", "on"}
FALSE_VALUES = {"0", "false", "no", "off"}
COOKIE_SAMESITE_VALUES = ("lax", "strict", "none")


def env_bool(name: str, default: bool = False) -> bool:
    """An unset or empty variable is the default; anything but on/off values stops the start."""
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    value = value.strip().lower()
    if value in TRUE_VALUES:
        return True
    if value in FALSE_VALUES:
        return False
    raise ConfigError(f"{name} must be true or false (also on/off, yes/no, 1/0), got {value!r}")


def env_positive_int(name: str, default: int) -> int:
    """An unset or empty variable is the default; anything but a whole number above 0 stops the start."""
    value = os.getenv(name, "").strip()
    if not value:
        return default
    try:
        number = int(value)
    except ValueError:
        number = 0
    if number <= 0:
        raise ConfigError(f"{name} must be a whole number above 0, got {value!r}")
    return number


def get_database_url() -> str:
    return os.getenv("DATABASE_URL", "sqlite:////data/app.db")


def get_public_url() -> str:
    """External base URL, e.g. https://kitchen.example.org (no path)."""
    value = _env("PUBLIC_URL").rstrip("/")
    if not value:
        raise ConfigError("PUBLIC_URL is not set, e.g. PUBLIC_URL=https://kitchen.example.org")
    parts = urlsplit(value)
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        raise ConfigError(f"PUBLIC_URL must start with http:// or https:// (got {value!r})")
    if parts.path not in {"", "/"}:
        raise ConfigError("PUBLIC_URL must not contain a path; serving under a sub-path is not supported")
    return f"{parts.scheme}://{parts.netloc}"


def get_allowed_origins() -> list[str]:
    """Origins allowed for state-changing requests: PUBLIC_URL plus optional CORS_ORIGINS."""
    origins = [get_public_url()]
    extra = os.getenv("CORS_ORIGINS", "")
    origins += [origin.strip().rstrip("/") for origin in extra.split(",") if origin.strip()]
    return origins


def csrf_enabled() -> bool:
    return env_bool("CSRF_PROTECTION", True)


def cookie_secure() -> bool:
    """Secure cookies unless explicitly disabled; defaults to on for an https PUBLIC_URL."""
    if os.getenv("COOKIE_SECURE", "").strip():
        return env_bool("COOKIE_SECURE")
    return get_public_url().startswith("https://")


def api_docs_enabled() -> bool:
    return env_bool("API_DOCS")


def get_cookie_samesite() -> str:
    value = os.getenv("COOKIE_SAMESITE", "").strip().lower()
    if not value:
        return "lax"
    if value not in COOKIE_SAMESITE_VALUES:
        raise ConfigError(f"COOKIE_SAMESITE must be one of lax, strict or none, got {value!r}")
    return value


def get_session_idle_minutes() -> int:
    return env_positive_int("SESSION_IDLE_MINUTES", 30 * 24 * 60)


def get_session_absolute_hours() -> int:
    return env_positive_int("SESSION_ABSOLUTE_HOURS", 90 * 24)


def get_default_timezone_name() -> str:
    return _env("DEFAULT_TIMEZONE", "UTC")


@lru_cache
def get_zone(name: str) -> ZoneInfo:
    """ZoneInfo for an IANA name; raises ValueError for unknown names."""
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValueError(f"Unknown time zone {name!r}") from exc


def is_valid_timezone(name: str) -> bool:
    try:
        get_zone(name)
    except ValueError:
        return False
    return True


def get_default_timezone() -> ZoneInfo:
    name = get_default_timezone_name()
    try:
        return get_zone(name)
    except ValueError as exc:
        raise ConfigError(f"Unknown time zone {name!r} in DEFAULT_TIMEZONE") from exc


REGISTRATION_MODES = ("invite", "open")


def get_registration_mode() -> str:
    """invite (default): accounts only through an invitation; open: anyone may register."""
    value = os.getenv("REGISTRATION", "").strip().lower() or "invite"
    if value not in REGISTRATION_MODES:
        raise ConfigError(f"REGISTRATION must be 'invite' or 'open' (got {value!r})")
    return value


def get_invite_expiry_days() -> int:
    return env_positive_int("INVITE_EXPIRY_DAYS", 7)


def get_security_log_days() -> int:
    """How long the security log keeps an entry."""
    return env_positive_int("SECURITY_LOG_DAYS", 180)


def _optional_url(name: str) -> str | None:
    value = os.getenv(name, "").strip()
    if not value:
        return None
    if urlsplit(value).scheme not in {"http", "https"}:
        raise ConfigError(f"{name} must start with http:// or https:// (got {value!r})")
    return value


def get_operator_links() -> dict[str, str | None]:
    """Imprint, privacy policy and terms of the operator; shown in the app when set."""
    return {
        "imprint_url": _optional_url("IMPRINT_URL"),
        "privacy_url": _optional_url("PRIVACY_URL"),
        "terms_url": _optional_url("TERMS_URL"),
    }


def get_vorzimma_url() -> str | None:
    """The household's overview (vorzimma): opened from there, the app shows a link back to it."""
    value = _optional_url("VORZIMMA_URL")
    if value and not urlsplit(value).netloc:
        raise ConfigError(f"VORZIMMA_URL needs a host, e.g. https://home.example.org (got {value!r})")
    return value


LIMIT_NAMES = ("MAX_GROUPS_PER_USER", "MAX_MEMBERS_PER_GROUP")


def get_limit(name: str) -> int | None:
    """A limit from the environment; empty or 0 = unlimited."""
    value = os.getenv(name, "").strip()
    if not value:
        return None
    try:
        number = int(value)
    except ValueError as exc:
        raise ConfigError(f"{name} must be a whole number (got {value!r})") from exc
    if number < 0:
        raise ConfigError(f"{name} must not be negative (got {value!r})")
    return number or None


@dataclass(frozen=True)
class OidcSettings:
    issuer: str
    client_id: str
    # None = public client: PKCE only, no client authentication at the token endpoint
    client_secret: str | None
    scopes: str
    # Name on the button, e.g. "Authelia"; None = a translated "single sign-on"
    label: str | None
    auto_create: bool


def get_oidc_settings() -> OidcSettings | None:
    """None when OIDC is not configured (OIDC_ISSUER empty)."""
    issuer = os.getenv("OIDC_ISSUER", "").strip()
    if not issuer:
        return None
    parts = urlsplit(issuer)
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        raise ConfigError(f"OIDC_ISSUER must start with https:// (got {issuer!r})")
    client_id = os.getenv("OIDC_CLIENT_ID", "").strip()
    if not client_id:
        raise ConfigError("OIDC_CLIENT_ID is required when OIDC_ISSUER is set")
    scopes = " ".join(os.getenv("OIDC_SCOPES", "").split()) or "openid profile email"
    if "openid" not in scopes.split():
        raise ConfigError(f"OIDC_SCOPES must contain openid (got {scopes!r})")
    secret = os.getenv("OIDC_CLIENT_SECRET", "").strip() or None
    secret_file = os.getenv("OIDC_CLIENT_SECRET_FILE", "").strip()
    if secret_file:
        try:
            secret = Path(secret_file).read_text(encoding="utf-8").strip() or None
        except OSError as exc:
            raise ConfigError(f"OIDC_CLIENT_SECRET_FILE cannot be read: {exc}") from exc
    return OidcSettings(
        # Compared exactly with the provider's "issuer"; only a trailing slash is forgiven
        issuer=issuer,
        client_id=client_id,
        client_secret=secret,
        scopes=scopes,
        label=os.getenv("OIDC_LABEL", "").strip()[:40] or None,
        auto_create=env_bool("OIDC_AUTO_CREATE", False),
    )


def password_login_enabled() -> bool:
    """PASSWORD_LOGIN=off: accounts log in, register and are set up through OIDC only."""
    return env_bool("PASSWORD_LOGIN", True)


def get_oidc_redirect_uri() -> str:
    return f"{get_public_url()}/api/v1/auth/oidc/callback"


def _validate_oidc() -> None:
    settings = get_oidc_settings()
    if settings is None:
        if not password_login_enabled():
            raise ConfigError("PASSWORD_LOGIN=off needs OIDC_ISSUER, otherwise nobody can log in")
        return
    if settings.auto_create and get_operator_links()["terms_url"]:
        raise ConfigError(
            "OIDC_AUTO_CREATE cannot be used with TERMS_URL: an account created on its first login "
            "never accepts the terms. Use REGISTRATION=open instead, the registration page offers the provider"
        )
    host = urlsplit(settings.issuer).hostname or ""
    if settings.issuer.startswith("http://") and host not in {"localhost", "127.0.0.1", "::1"}:
        logger.warning("OIDC_ISSUER uses http://; the provider should be reached over https")


MIN_INACTIVE_DELETE_MONTHS = 3


def get_inactive_delete_months() -> int | None:
    """Delete accounts after this many months without a login (with a warning first); None = never."""
    value = os.getenv("INACTIVE_DELETE_MONTHS", "").strip()
    if not value or value == "0":
        return None
    try:
        months = int(value)
    except ValueError as exc:
        raise ConfigError(f"INACTIVE_DELETE_MONTHS must be a whole number (got {value!r})") from exc
    if months < MIN_INACTIVE_DELETE_MONTHS:
        raise ConfigError(
            f"INACTIVE_DELETE_MONTHS must be at least {MIN_INACTIVE_DELETE_MONTHS} or 0 for never (got {value!r})"
        )
    return months


SMTP_SECURITY_MODES = {"starttls": 587, "tls": 465, "none": 25}


@dataclass(frozen=True)
class MailSettings:
    sender: str
    host: str | None
    port: int
    security: str
    username: str | None
    password: str | None
    # Development and tests: write each mail as a .eml file here instead of sending it
    directory: Path | None


def get_mail_settings() -> MailSettings | None:
    """E-mail is optional: off unless MAIL_FROM and SMTP_HOST (or MAIL_DIR) are set."""
    sender = os.getenv("MAIL_FROM", "").strip()
    host = os.getenv("SMTP_HOST", "").strip() or None
    directory = os.getenv("MAIL_DIR", "").strip() or None
    if not sender and not host and not directory:
        return None
    if not sender:
        raise ConfigError(f"MAIL_FROM is not set, e.g. MAIL_FROM={APP_NAME} <noreply@example.org>")
    if not host and not directory:
        raise ConfigError("MAIL_FROM is set but SMTP_HOST is not; set both to send e-mail")
    if "\n" in sender or "\r" in sender or "@" not in parseaddr(sender)[1]:
        raise ConfigError(f"MAIL_FROM is not an e-mail address (got {sender!r})")
    security = os.getenv("SMTP_SECURITY", "").strip().lower() or "starttls"
    if security not in SMTP_SECURITY_MODES:
        raise ConfigError(f"SMTP_SECURITY must be starttls, tls or none (got {security!r})")
    port_text = os.getenv("SMTP_PORT", "").strip()
    try:
        port = int(port_text) if port_text else SMTP_SECURITY_MODES[security]
    except ValueError as exc:
        raise ConfigError(f"SMTP_PORT must be a number (got {port_text!r})") from exc
    password = os.getenv("SMTP_PASSWORD", "") or None
    password_file = os.getenv("SMTP_PASSWORD_FILE", "").strip()
    if password_file:
        try:
            password = Path(password_file).read_text(encoding="utf-8").strip()
        except OSError as exc:
            raise ConfigError(f"SMTP_PASSWORD_FILE cannot be read: {exc}") from exc
    return MailSettings(
        sender=sender,
        host=host,
        port=port,
        security=security,
        username=os.getenv("SMTP_USERNAME", "").strip() or None,
        password=password,
        directory=Path(directory) if directory else None,
    )


def mail_enabled() -> bool:
    return get_mail_settings() is not None


# Hosts of the browsers' push services; the server only ever sends to these (no requests to
# arbitrary URLs a client hands in). PUSH_ALLOWED_HOSTS adds more, comma-separated.
PUSH_HOSTS = (
    "fcm.googleapis.com",  # Chrome, Edge on Android, Samsung Internet, Brave, Opera
    "push.services.mozilla.com",  # Firefox
    "push.apple.com",  # Safari on macOS, iOS and iPadOS (web.push.apple.com)
    "notify.windows.com",  # Edge on Windows (*.notify.windows.com)
)


@dataclass(frozen=True)
class PushSettings:
    # "mailto:…" or "https://…": how push services can reach the operator (VAPID "sub")
    subject: str
    # PEM file with the VAPID private key; None = generated once and kept in the database
    key_file: Path | None
    allowed_hosts: tuple[str, ...]
    # Development and tests: write each notification as a .json file here instead of sending it
    directory: Path | None


def get_push_settings() -> PushSettings | None:
    """Web Push is on by default (it needs no external account); PUSH=off turns it off, and so does DEMO_MODE."""
    if not env_bool("PUSH", True) or demo_mode():
        return None
    subject = os.getenv("VAPID_SUBJECT", "").strip() or get_public_url()
    if not subject.startswith(("mailto:", "https://", "http://")):
        raise ConfigError(f"VAPID_SUBJECT must start with mailto: or https:// (got {subject!r})")
    key_file = os.getenv("VAPID_PRIVATE_KEY_FILE", "").strip()
    if key_file and not Path(key_file).is_file():
        raise ConfigError(f"VAPID_PRIVATE_KEY_FILE cannot be read: {key_file}")
    extra = os.getenv("PUSH_ALLOWED_HOSTS", "")
    hosts = PUSH_HOSTS + tuple(host.strip().lower() for host in extra.split(",") if host.strip())
    directory = os.getenv("PUSH_DIR", "").strip()
    return PushSettings(
        subject=subject,
        key_file=Path(key_file) if key_file else None,
        allowed_hosts=hosts,
        directory=Path(directory) if directory else None,
    )


def push_enabled() -> bool:
    return get_push_settings() is not None


def get_photos_dir() -> Path:
    """Where recipe photos are stored: PHOTOS_DIR, or "photos" next to the SQLite file."""
    value = os.getenv("PHOTOS_DIR", "").strip()
    if value:
        return Path(value)
    url = get_database_url()
    prefix = "sqlite:///"
    path = url[len(prefix) :] if url.startswith(prefix) else ""
    if not path or path == ":memory:" or path.startswith("file:"):
        raise ConfigError("Set PHOTOS_DIR (recipe photos): the database is not a SQLite file to put them next to")
    return Path(path).resolve().parent / "photos"


def get_max_photo_bytes() -> int:
    """Largest photo accepted. The app shrinks photos before sending; the server stores its own smaller copy."""
    return env_positive_int("MAX_PHOTO_KB", 12 * 1024) * 1024


def url_import_enabled() -> bool:
    """Recipes can be read from a web address (the server fetches the page); URL_IMPORT=off turns it off."""
    return env_bool("URL_IMPORT", True)


def barcode_lookup_enabled() -> bool:
    """An unknown barcode is looked up at Open Food Facts (only the number is sent, by the
    server); BARCODE_LOOKUP=off turns it off, and so does DEMO_MODE."""
    return env_bool("BARCODE_LOOKUP", True) and not demo_mode()


def recipe_sharing_enabled() -> bool:
    """A recipe can be given a link that shows it without an account; RECIPE_SHARING=off turns
    that off (links made before stop opening), and so does DEMO_MODE."""
    return env_bool("RECIPE_SHARING", True) and not demo_mode()


def get_barcode_lookup_url() -> str:
    """Where barcodes are looked up: Open Food Facts, or a mirror with the same API."""
    return (_env("BARCODE_LOOKUP_URL", "") or "https://world.openfoodfacts.org").rstrip("/")


AI_EFFORTS = ("low", "medium", "high", "xhigh", "max")


@dataclass(frozen=True)
class AiSettings:
    api_key: str
    model: str
    effort: str
    # Imports per household within 24 hours; None = unlimited
    per_day: int | None


def get_ai_settings() -> AiSettings | None:
    """Recipes from a photo or a text, read by Claude. None unless the operator brought a key
    (ANTHROPIC_API_KEY or ANTHROPIC_API_KEY_FILE): every instance uses its own."""
    key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    key_file = os.getenv("ANTHROPIC_API_KEY_FILE", "").strip()
    if key_file:
        try:
            key = Path(key_file).read_text(encoding="utf-8").strip()
        except OSError as exc:
            raise ConfigError(f"ANTHROPIC_API_KEY_FILE cannot be read: {exc}") from exc
    if not key:
        return None
    effort = os.getenv("AI_EFFORT", "").strip().lower() or "medium"
    if effort not in AI_EFFORTS:
        raise ConfigError(f"AI_EFFORT must be one of {', '.join(AI_EFFORTS)} (got {effort!r})")
    per_day = os.getenv("AI_IMPORTS_PER_DAY", "").strip()
    return AiSettings(
        api_key=key,
        model=os.getenv("AI_MODEL", "").strip() or "claude-sonnet-5-5",
        effort=effort,
        per_day=get_limit("AI_IMPORTS_PER_DAY") if per_day else 30,
    )


def get_web_sources_value() -> str:
    """WEB_SOURCES: the sites whose newest recipes the recipes page links to (see app/services/web_sources.py)."""
    return os.getenv("WEB_SOURCES", "")


def get_import_allowed_hosts() -> frozenset[str]:
    """Hosts the import may fetch although they are in a private network (an own recipe site at home)."""
    value = os.getenv("IMPORT_ALLOWED_HOSTS", "")
    return frozenset(host.strip().lower() for host in value.split(",") if host.strip())


def _validate_web_sources() -> None:
    from app.services.web_sources import parse_setting  # the registry lives with the service

    parse_setting(get_web_sources_value())


# Settings that no longer mean anything; a start with one of them set logs a warning and goes on
REMOVED_SETTINGS = {
    "CATALOG": "the recipe catalogue was removed in 0.8.0-rc.9",
    "CATALOG_IMAGES": "the recipe catalogue was removed in 0.8.0-rc.9",
    "CATALOG_DRAFTS": "the recipe catalogue was removed in 0.8.0-rc.9",
}


def warn_removed_settings() -> None:
    for name, reason in REMOVED_SETTINGS.items():
        if os.getenv(name, "").strip():
            logger.warning("%s is set but no longer means anything: %s; remove it", name, reason)


def demo_mode() -> bool:
    """DEMO_MODE=on: a public demo with one shared account that resets itself every hour
    (app/services/demo_service.py)."""
    return env_bool("DEMO_MODE", False)


def _check_demo_mode() -> None:
    """The demo turns off what makes no sense for a shared account that anyone can use, or what
    would cost the operator: it refuses settings that ask for it explicitly."""
    conflicts = []
    for name in ("PUSH", "BARCODE_LOOKUP", "RECIPE_SHARING"):
        if os.getenv(name, "").strip() and env_bool(name, False):
            conflicts.append(f"{name}=on")
    if get_registration_mode() != "invite":
        conflicts.append("REGISTRATION=open")
    if not env_bool("PASSWORD_LOGIN", True):
        conflicts.append("PASSWORD_LOGIN=off")
    for name in ("OIDC_ISSUER", "MAIL_FROM", "SMTP_HOST", "ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY_FILE"):
        if os.getenv(name, "").strip():
            conflicts.append(name)
    if conflicts:
        raise ConfigError(f"DEMO_MODE=on does not work with {', '.join(conflicts)}; leave them unset")


def validate() -> None:
    """Fail fast at startup with a readable message instead of on the first request."""
    warn_removed_settings()
    if demo_mode():
        _check_demo_mode()
    get_public_url()
    csrf_enabled()
    cookie_secure()
    api_docs_enabled()
    get_cookie_samesite()
    get_session_idle_minutes()
    get_session_absolute_hours()
    get_invite_expiry_days()
    get_security_log_days()
    password_login_enabled()
    get_default_timezone()
    get_registration_mode()
    get_operator_links()
    get_vorzimma_url()
    for name in LIMIT_NAMES:
        get_limit(name)
    get_inactive_delete_months()
    get_mail_settings()
    get_push_settings()
    get_photos_dir()
    get_max_photo_bytes()
    url_import_enabled()
    recipe_sharing_enabled()
    _validate_web_sources()
    get_ai_settings()
    _validate_oidc()
