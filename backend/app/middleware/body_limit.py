import re

from fastapi import Request
from fastapi.responses import JSONResponse

from app.errors import error_body

# Everything except an upload is small JSON; 1 MB leaves room for long recipes and big lists
MAX_BODY_BYTES = 1024 * 1024
# Uploads read their body in pieces and stop at their own limit (MAX_PHOTO_KB, a household export)
UPLOAD_PATHS = re.compile(r"^/v1/groups/(\d+/recipes/(\d+/photos|import-ai)|\d+/products/\d+/photo|import(/preview)?)$")


def route_path(scope) -> str:
    """The path below the mount: under app.web the API is mounted at /api, and Starlette keeps the
    full path in ``path`` (/api/v1/…) with the mount point in ``root_path``."""
    path, root = scope["path"], scope.get("root_path", "")
    return path[len(root) :] if root and path.startswith(root) else path


async def limit_body(request: Request, call_next):
    """Refuse a large body before it is read: FastAPI reads and parses a JSON body before any
    dependency runs. The server enforces Content-Length, so a body cannot be longer than it says.
    A body sent in chunks has no length to check and is refused; browsers, curl and reverse
    proxies send a length."""
    if UPLOAD_PATHS.match(route_path(request.scope)):
        return await call_next(request)
    length = request.headers.get("Content-Length")
    if length is not None:
        if not length.isdigit() or int(length) > MAX_BODY_BYTES:
            body = error_body("request_too_large", "The request is too large", max_kb=MAX_BODY_BYTES // 1024)
            return JSONResponse(status_code=413, content=body)
    elif "Transfer-Encoding" in request.headers:
        body = error_body("length_required", "Send the request with a Content-Length")
        return JSONResponse(status_code=411, content=body)
    return await call_next(request)
