"""Test environment: in-memory SQLite, fixed clock, TestClients with logged-in users."""

import tempfile
from datetime import date
from unittest import mock

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.api.dependencies.clock import FixedClock, get_clock
from app.api.routers.auth import register_rate_limiter
from app.api.routers.setup import setup_rate_limiter
from app.db.database import Base, configure_sqlite, get_db
from app.main import app
from app.repositories.auth_repository import AuthRepository
from app.services.auth_service import AuthService
from app.services.connect_service import grants, invitation_limiter
from app.services.invitation_service import invitation_rate_limiter, reset_account_limiter, reset_ip_limiter
from app.services.login_rate_limiter import login_rate_limiter
from app.services.mail import account_mail_limiter
from app.services.oidc_service import oidc_rate_limiter

PASSWORD = "sicheres-passwort-123"
TEST_ORIGIN = "http://localhost:5173"
# Independent of the surrounding environment (e.g. docker compose run with production
# values): CSRF on, allowed origin = the test clients' origin, default time zone.
TEST_ENV = {
    "PUBLIC_URL": TEST_ORIGIN,
    # No overview to connect with unless a test sets one (tests/test_connect.py)
    "VORZIMMA_URL": "",
    "CSRF_PROTECTION": "true",
    "COOKIE_SECURE": "false",
    "CORS_ORIGINS": "",
    "DEFAULT_TIMEZONE": "",
    # E-mail off unless a test turns it on (MailOutbox)
    "MAIL_FROM": "",
    "SMTP_HOST": "",
    "MAIL_DIR": "",
    # Barcodes are never looked up on the internet; tests that look at it replace the fetch
    "BARCODE_LOOKUP": "off",
    "BARCODE_LOOKUP_URL": "",
    # Web Push on (its default), sending replaced in tests that look at it (PushOutbox)
    "PUSH": "",
    "PUSH_DIR": "",
    "VAPID_SUBJECT": "",
    "VAPID_PRIVATE_KEY_FILE": "",
    "PUSH_ALLOWED_HOSTS": "",
    # Hosting: no limits unless a test sets them
    "MAX_GROUPS_PER_USER": "",
    "MAX_MEMBERS_PER_GROUP": "",
    # OIDC off, passwords on, unless a test sets them (tests/test_oidc_flows.py)
    "OIDC_ISSUER": "",
    "OIDC_CLIENT_ID": "",
    "OIDC_CLIENT_SECRET": "",
    "OIDC_CLIENT_SECRET_FILE": "",
    "OIDC_SCOPES": "",
    "OIDC_LABEL": "",
    "OIDC_AUTO_CREATE": "",
    "PASSWORD_LOGIN": "",
    "TERMS_URL": "",
    "REGISTRATION": "",
    "SECURITY_LOG_DAYS": "",
    # Recipes: no outgoing requests unless a test replaces safe_fetch
    "URL_IMPORT": "",
    "IMPORT_ALLOWED_HOSTS": "",
    # No other sites unless a test names them (tests/test_web_sources.py)
    "WEB_SOURCES": "",
    "MAX_PHOTO_KB": "",
    # The model: off unless a test brings a key and replaces the client (tests/test_ai_import.py)
    "ANTHROPIC_API_KEY": "",
    "ANTHROPIC_API_KEY_FILE": "",
    "AI_MODEL": "",
    "AI_EFFORT": "",
    "AI_IMPORTS_PER_DAY": "",
    # A normal instance unless a test is about the demo (tests/test_demo.py)
    "DEMO_MODE": "",
}
HEADERS = {"X-App-CSRF": "1", "Origin": TEST_ORIGIN}


class ApiTestEnvironment:
    def __init__(self, today: date = date(2026, 11, 24)):
        self.today = today
        # Photos go to a directory of their own, removed with the environment
        self._photos = tempfile.TemporaryDirectory()
        self._env = mock.patch.dict("os.environ", {**TEST_ENV, "PHOTOS_DIR": self._photos.name})
        self._env.start()
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        configure_sqlite(self.engine)
        Base.metadata.create_all(self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False)
        for limiter in (
            login_rate_limiter,
            invitation_rate_limiter,
            invitation_limiter,
            register_rate_limiter,
            reset_ip_limiter,
            reset_account_limiter,
            account_mail_limiter,
            oidc_rate_limiter,
            setup_rate_limiter,
        ):
            limiter.reset()
        grants.reset()

        def _db():
            db = self.SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = _db
        app.dependency_overrides[get_clock] = lambda: FixedClock(self.today)

    def create_user(
        self, username: str = "alex", password: str = PASSWORD, display_name: str | None = None, role: str = "user"
    ):
        db = self.SessionLocal()
        try:
            return AuthService(AuthRepository(db)).create_user(username, password, display_name, role=role)
        finally:
            db.close()

    def client(self, username: str | None = "alex", password: str = PASSWORD) -> TestClient:
        client = TestClient(app, headers=HEADERS)
        if username:
            response = client.post("/v1/auth/login", json={"username": username, "password": password})
            assert response.status_code == 200, response.text
        return client

    def close(self):
        app.dependency_overrides.clear()
        self.engine.dispose()
        self._env.stop()
        self._photos.cleanup()


def token_of(url: str) -> str:
    """The token of an invitation link (PUBLIC_URL/invite#<token>)."""
    assert "/invite#" in url, url
    return url.split("#", 1)[1]


def accept(client: TestClient, url: str, **fields):
    """Use an invitation link; without a session this creates the account given in fields."""
    return client.post("/v1/invites/accept", json={"token": token_of(url), **fields})


class GroupSetupMixin:
    """A household with alex (its admin, also instance admin) and sam (joined by invitation)."""

    def setUp(self):
        self.env = ApiTestEnvironment()
        self.env.create_user("alex", display_name="Alex", role="admin")
        self.alex = self.env.client("alex")
        group = self.alex.post("/v1/groups", json={"name": "Test household", "language": "de"}).json()
        self.gid = group["id"]
        # A new household starts with plan, recipes and shopping list; the tests want the rest as well
        everything = {"uses_pantry": True, "uses_costs": True, "uses_nutrition": True}
        assert self.alex.patch(f"/v1/groups/{self.gid}", json=everything).status_code == 200
        self.alex_id = group["members"][0]["user_id"]
        invite = self.alex.post(f"/v1/groups/{self.gid}/invites").json()
        self.sam = self.env.client(None)
        response = accept(self.sam, invite["url"], username="sam", display_name="Sam", password=PASSWORD)
        assert response.status_code == 200, response.text
        self.sam_id = self.sam.get("/v1/auth/me").json()["id"]
        self.base = f"/v1/groups/{self.gid}"

    def tearDown(self):
        self.env.close()
