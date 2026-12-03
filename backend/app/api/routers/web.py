"""Recipes on other sites: the newest of the sites the operator named (WEB_SOURCES), as links."""

from fastapi import APIRouter, Depends, Path, Query, status

from app.api.dependencies.group import require_member
from app.schemas.web import WebLinkPage, WebSourceRead
from app.services import web_sources
from app.services.access import GroupContext

router = APIRouter()

SourceKey = Path(max_length=40, pattern=r"^[a-z0-9-]+$")


@router.get("/web/links", response_model=WebLinkPage)
def links(
    source: str | None = Query(None, max_length=40),
    q: str | None = Query(None, max_length=200),
    offset: int = Query(0, ge=0, le=10000),
    ctx: GroupContext = Depends(require_member),
):
    return web_sources.links(ctx, source, q, offset)


@router.get("/web/sources", response_model=list[WebSourceRead])
def sources(ctx: GroupContext = Depends(require_member)):
    return web_sources.sources(ctx)


@router.put("/web/sources/{key}/hidden", status_code=status.HTTP_204_NO_CONTENT)
def hide(key: str = SourceKey, ctx: GroupContext = Depends(require_member)):
    web_sources.set_hidden(ctx, key, True)


@router.delete("/web/sources/{key}/hidden", status_code=status.HTTP_204_NO_CONTENT)
def show(key: str = SourceKey, ctx: GroupContext = Depends(require_member)):
    web_sources.set_hidden(ctx, key, False)
