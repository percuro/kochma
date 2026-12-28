from fastapi import Depends, FastAPI
from fastapi.openapi.utils import get_openapi

from app import __version__
from app.api.contract import INTERNAL_NOTE, STABILITY_KEY, is_stable
from app.api.dependencies.auth import require_admin, require_user
from app.api.routers.account import router as account_router
from app.api.routers.admin import router as admin_router
from app.api.routers.auth import router as auth_router
from app.api.routers.barcodes import router as barcodes_router
from app.api.routers.catalog import router as catalog_router
from app.api.routers.connect import router as connect_router
from app.api.routers.groups import router as groups_router
from app.api.routers.health import router as health_router
from app.api.routers.invitations import router as invitations_router
from app.api.routers.meta import router as meta_router
from app.api.routers.notifications import router as notifications_router
from app.api.routers.nutrition import router as nutrition_router
from app.api.routers.oidc import router as oidc_router
from app.api.routers.pantry import router as pantry_router
from app.api.routers.plan import router as plan_router
from app.api.routers.recipes import router as recipes_router
from app.api.routers.setup import router as setup_router
from app.api.routers.shared import router as shared_router
from app.api.routers.shopping import router as shopping_router
from app.api.routers.tastes import router as tastes_router
from app.api.routers.web import router as web_router
from app.config import APP_NAME, api_docs_enabled
from app.middleware.body_limit import limit_body
from app.middleware.csrf import enforce_csrf
from app.services.auth_service import SESSION_COOKIE_NAME
from app.services.token_service import ANY_SCOPE, TOKEN_ROUTES

# API docs only on request (API_DOCS=true); not public in production
_docs = api_docs_enabled()
app = FastAPI(
    title=f"{APP_NAME} API",
    version=__version__,
    docs_url="/docs" if _docs else None,
    redoc_url="/redoc" if _docs else None,
    openapi_url="/openapi.json" if _docs else None,
)
app.middleware("http")(enforce_csrf)
# Registered last, so it runs first: a large body is refused before anything reads it
app.middleware("http")(limit_body)

# Mounted under /api by app.web: /api/v1/groups → /v1/groups here
app.include_router(health_router)
app.include_router(meta_router, prefix="/v1", tags=["meta"])
app.include_router(setup_router, prefix="/v1/setup", tags=["setup"])
app.include_router(auth_router, prefix="/v1/auth", tags=["auth"])
app.include_router(oidc_router, prefix="/v1/auth/oidc", tags=["auth"])
app.include_router(invitations_router, prefix="/v1/invites", tags=["invitations"])
app.include_router(shared_router, prefix="/v1/shared", tags=["shared"])
# Not under `protected`: the overview's server collects its key without a session
app.include_router(connect_router, prefix="/v1/connect", tags=["connect"])
protected = [Depends(require_user)]
app.include_router(account_router, prefix="/v1/account", tags=["account"], dependencies=protected)
app.include_router(notifications_router, prefix="/v1/account", tags=["notifications"], dependencies=protected)
app.include_router(admin_router, prefix="/v1/admin", tags=["admin"], dependencies=[Depends(require_admin)])
app.include_router(groups_router, prefix="/v1/groups", tags=["groups"], dependencies=protected)
in_group = {"prefix": "/v1/groups/{group_id}", "dependencies": protected}
app.include_router(catalog_router, tags=["products"], **in_group)
app.include_router(recipes_router, tags=["recipes"], **in_group)
app.include_router(shopping_router, tags=["shopping"], **in_group)
app.include_router(pantry_router, tags=["pantry"], **in_group)
app.include_router(plan_router, tags=["plan"], **in_group)
app.include_router(barcodes_router, tags=["barcodes"], **in_group)
app.include_router(tastes_router, tags=["tastes"], **in_group)
app.include_router(nutrition_router, tags=["nutrition"], **in_group)
app.include_router(web_router, tags=["web"], **in_group)


def build_openapi() -> dict:
    """The OpenAPI document, with every operation marked stable or internal (app/api/contract.py)
    and the operations a key for other apps reaches marked with its scope."""
    if app.openapi_schema is not None:
        return app.openapi_schema
    schema = get_openapi(title=app.title, version=app.version, description=app.description, routes=app.routes)
    schema["servers"] = [{"url": "/api"}]
    schema.setdefault("components", {})["securitySchemes"] = {
        "session": {"type": "apiKey", "in": "cookie", "name": SESSION_COOKIE_NAME},
        "apiKey": {"type": "http", "scheme": "bearer", "description": "Key for other apps (ak_…)"},
    }
    for path, operations in schema["paths"].items():
        for method, operation in operations.items():
            stable = is_stable(method, path)
            operation[STABILITY_KEY] = "stable" if stable else "internal"
            if not stable:
                operation["description"] = f"{operation.get('description', '').strip()}\n\n{INTERNAL_NOTE}".strip()
            scope = TOKEN_ROUTES.get((method.upper(), path))
            if scope is None:
                continue
            if scope == ANY_SCOPE:
                operation["security"] = [{"apiKey": []}]
                note = "Key for other apps: any."
            else:
                operation["security"] = [{"session": []}, {"apiKey": [scope]}]
                note = f"Key for other apps: scope `{scope}`."
            operation["description"] = f"{operation.get('description', '').strip()}\n\n{note}".strip()
    app.openapi_schema = schema
    return schema


app.openapi = build_openapi
