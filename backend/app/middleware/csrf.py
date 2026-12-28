from urllib.parse import urlparse

from fastapi import Request
from fastapi.responses import JSONResponse

from app.config import csrf_enabled, get_allowed_origins
from app.errors import error_body
from app.services.auth_service import SESSION_COOKIE_NAME
from app.services.token_service import bearer_token

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
CSRF_HEADER = "X-App-CSRF"
CODE_EXCHANGE = "/v1/connect/token"


def _is_code_exchange(request: Request) -> bool:
    """The overview's server collects its key (connect_service). It has no session a foreign site
    could misuse; the one-time code and the secret in the body are what counts."""
    path = request.scope["path"]
    root = request.scope.get("root_path", "")
    if root and path.startswith(root):
        path = path[len(root) :]
    return request.method == "POST" and path == CODE_EXCHANGE and SESSION_COOKIE_NAME not in request.cookies


def _rejected() -> JSONResponse:
    return JSONResponse(status_code=403, content=error_body("csrf_rejected", "Request origin not allowed"))


async def enforce_csrf(request: Request, call_next):
    """Changes need the custom header (not sendable cross-site without CORS) and a trusted origin."""
    if not csrf_enabled() or request.method not in UNSAFE_METHODS:
        return await call_next(request)
    # A key for another app is no browser: a page elsewhere cannot send it (nor read it), so
    # there is nothing to forge. Not with a session cookie: then the browser rules apply.
    if bearer_token(request) and not request.cookies.get(SESSION_COOKIE_NAME):
        return await call_next(request)
    if _is_code_exchange(request):
        return await call_next(request)

    if request.headers.get(CSRF_HEADER) != "1":
        return _rejected()

    origin = request.headers.get("Origin")
    if not origin:
        referer = request.headers.get("Referer")
        if referer:
            parsed = urlparse(referer)
            origin = f"{parsed.scheme}://{parsed.netloc}"
    if not origin or origin.rstrip("/") not in set(get_allowed_origins()):
        return _rejected()

    return await call_next(request)
