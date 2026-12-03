from datetime import datetime

from pydantic import BaseModel


class WebLinkRead(BaseModel):
    """A recipe on another site: its title and address; the recipe itself is fetched on taking it over."""

    id: int
    source: str
    site: str
    url: str
    title: str
    date: datetime
    # The household's recipe taken over from this address, if any
    saved_recipe_id: int | None = None


class WebLinkPage(BaseModel):
    links: list[WebLinkRead]
    more: bool


class WebSourceRead(BaseModel):
    key: str
    name: str
    home: str
    language: str | None
    hidden: bool
    links: int
    fetched_at: datetime | None
    ok: bool | None
    error: str | None


class WebRefreshOutcome(BaseModel):
    source: str
    ok: bool
    count: int
    error: str | None = None
