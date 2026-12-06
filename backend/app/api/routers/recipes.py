"""Recipes with their photos, the import from a web address, and what cooking leaves behind."""

import base64
import binascii
import json
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Path, Query, Request, Response, status
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import ValidationError

from app.api.dependencies.clock import get_group_today
from app.api.dependencies.demo import NOT_IN_DEMO
from app.api.dependencies.group import require_member
from app.config import APP_SLUG, get_max_photo_bytes
from app.errors import AppError
from app.schemas.kitchen import (
    AiDrafts,
    AiImport,
    Cooked,
    CookedRecipe,
    ImportPage,
    ImportUrl,
    ParsedLineRead,
    ParseRequest,
    PhotoFromUrl,
    PhotoRead,
    RatingWrite,
    RecipeDraft,
    RecipeRatings,
    RecipeRead,
    RecipeSummary,
    RecipeWrite,
    ShareRead,
    ShoppingAdded,
    SocialText,
    SocialUrl,
    ToShopping,
    fields_of,
)
from app.schemas.pantry import Suggestion
from app.services import (
    photo_service,
    recipe_ai,
    recipe_import,
    recipe_service,
    share_service,
    social_text,
    stock_service,
)
from app.services.access import GroupContext
from app.services.idempotency import idempotency_key

router = APIRouter()

# A photo is served on its own: nothing in it may run, load or be framed
IMAGE_POLICY = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"
PHOTO_FILE = Path(pattern=r"^[0-9a-f]{32}\.jpg$")


def _replayed(replayed: bool, response: Response) -> None:
    if replayed:
        response.status_code = status.HTTP_200_OK
        response.headers["Idempotent-Replayed"] = "true"


@router.get("/recipes", response_model=list[RecipeSummary])
def list_recipes(ctx: GroupContext = Depends(require_member)):
    return recipe_service.list_recipes(ctx)


@router.post("/recipes", response_model=RecipeRead, status_code=status.HTTP_201_CREATED)
def create_recipe(
    data: RecipeWrite,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    key: str | None = Depends(idempotency_key),
):
    recipe, replayed = recipe_service.create_recipe(ctx, data, key)
    _replayed(replayed, response)
    return recipe


@router.post("/recipes/parse", response_model=list[ParsedLineRead])
def parse_lines(data: ParseRequest, ctx: GroupContext = Depends(require_member)):
    """How ingredient lines will be understood; saves nothing."""
    return recipe_service.preview(ctx, data.lines)


@router.post("/recipes/import-url", response_model=RecipeDraft)
def import_url(data: ImportUrl, ctx: GroupContext = Depends(require_member)):
    """Read the recipe a web page describes; saves nothing, the result fills the form."""
    return recipe_import.import_url(data.url)


@router.post("/recipes/import-page", response_model=RecipeDraft)
def import_page(data: ImportPage, ctx: GroupContext = Depends(require_member)):
    """Read the recipe from what a browser took from a page (a bookmarklet or a shortcut): the
    server fetches nothing, so it works for sites that refuse requests from servers."""
    return recipe_import.read_page(data.html, data.url)


# Six photos as base64 and a text: the app shrinks photos before sending, this leaves room
MAX_AI_IMPORT_BYTES = 24 * 1024 * 1024


async def ai_import_body(request: Request) -> AiImport:
    """The body of an import with the model, read up to its own limit (exempt from the 1 MB of other requests)."""
    too_large = AppError(
        status.HTTP_413_CONTENT_TOO_LARGE,
        "request_too_large",
        "The request is too large",
        max_kb=MAX_AI_IMPORT_BYTES // 1024,
    )
    length = request.headers.get("content-length", "")
    if length.isdigit() and int(length) > MAX_AI_IMPORT_BYTES:
        raise too_large
    size, chunks = 0, []
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_AI_IMPORT_BYTES:
            raise too_large
        chunks.append(chunk)
    try:
        return AiImport.model_validate(json.loads(b"".join(chunks)))
    except (ValueError, ValidationError):
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "ai_nothing", "Send at least a photo or a text") from None


@router.post("/recipes/import-ai", response_model=AiDrafts)
def import_ai(data: AiImport = Depends(ai_import_body), ctx: GroupContext = Depends(require_member)):
    """Read recipes from photos and/or a text with the model the operator set up; saves nothing.

    The pictures and the text go to Anthropic for this request. Off (404 ai_off) unless the
    instance has a key.
    """
    try:
        images = [base64.b64decode(image, validate=True) for image in data.images]
    except (binascii.Error, ValueError):
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "photo_invalid", "This is not a usable photo") from None
    return {"recipes": recipe_ai.read(ctx, images, data.text, data.source_url)}


@router.post("/recipes/social-text", response_model=SocialText)
def social_post_text(data: SocialUrl, ctx: GroupContext = Depends(require_member)):
    """The caption of a post, to read a recipe from. Only where the platform gives it to a server (TikTok)."""
    return social_text.caption(data.url)


@router.get("/recipes/{recipe_id}", response_model=RecipeRead)
def read_recipe(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    return recipe_service.recipe_read(ctx, recipe_service.get_recipe(ctx, recipe_id))


@router.put("/recipes/{recipe_id}", response_model=RecipeRead)
def update_recipe(recipe_id: int, data: RecipeWrite, ctx: GroupContext = Depends(require_member)):
    return recipe_service.update_recipe(ctx, recipe_id, data)


@router.delete("/recipes/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipe(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    recipe_service.delete_recipe(ctx, recipe_id)


@router.put("/recipes/{recipe_id}/rating", response_model=RecipeRatings)
def rate_recipe(recipe_id: int, data: RatingWrite, ctx: GroupContext = Depends(require_member)):
    """The own rating, one to five stars; sent again, it replaces the earlier one."""
    return recipe_service.rate(ctx, recipe_id, data.stars)


@router.delete("/recipes/{recipe_id}/rating", response_model=RecipeRatings)
def unrate_recipe(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    """Take the own rating back."""
    return recipe_service.unrate(ctx, recipe_id)


@router.post("/recipes/{recipe_id}/cooked", response_model=CookedRecipe)
def mark_cooked(
    recipe_id: int,
    data: Cooked | None = None,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
    key: str | None = Depends(idempotency_key),
):
    """Note that the recipe was cooked; ``used`` (from GET …/consumption, as confirmed) is taken from
    the pantry as one batch."""
    data = data or Cooked()
    used = [stock_service.Used(**fields_of(item)) for item in data.used]
    leftovers = stock_service.Leftovers(**fields_of(data.leftovers)) if data.leftovers else None
    return recipe_service.mark_cooked(
        ctx, recipe_id, today, data.servings, used, key, leftovers, data.plan_entry_id, data.note
    )


@router.delete("/recipes/{recipe_id}/cook-notes/{cook_log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_cook_note(recipe_id: int, cook_log_id: int, ctx: GroupContext = Depends(require_member)):
    """Remove a note from cooking; that the recipe was cooked that day stays."""
    recipe_service.delete_cook_note(ctx, recipe_id, cook_log_id)


@router.get("/recipes/{recipe_id}/consumption", response_model=list[Suggestion])
def consumption(
    recipe_id: int,
    servings: int | None = Query(default=None, ge=1, le=999),
    ctx: GroupContext = Depends(require_member),
):
    """What cooking the recipe for ``servings`` (default: the recipe's) would take from the pantry."""
    recipe = recipe_service.get_recipe(ctx, recipe_id)
    return stock_service.suggest_consumption(ctx, recipe, servings or recipe.servings)


@router.post("/recipes/{recipe_id}/shopping", response_model=ShoppingAdded)
def to_shopping(recipe_id: int, data: ToShopping, ctx: GroupContext = Depends(require_member)):
    return {"added": recipe_service.to_shopping(ctx, recipe_id, data.servings, data.ingredient_ids)}


# ---------- Photos ----------


async def photo_body(request: Request) -> bytes:
    """The raw body, at most MAX_PHOTO_KB (checked while reading, not only by the header)."""
    maximum = get_max_photo_bytes()
    too_large = AppError(
        status.HTTP_413_CONTENT_TOO_LARGE, "photo_too_large", "The photo is too large", max_kb=maximum // 1024
    )
    length = request.headers.get("content-length", "")
    if length.isdigit() and int(length) > maximum:
        raise too_large
    size, chunks = 0, []
    async for chunk in request.stream():
        size += len(chunk)
        if size > maximum:
            raise too_large
        chunks.append(chunk)
    return b"".join(chunks)


@router.post(
    "/recipes/{recipe_id}/photos",
    response_model=PhotoRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=NOT_IN_DEMO,
)
def add_photo(
    recipe_id: int,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    data: bytes = Depends(photo_body),
    key: str | None = Depends(idempotency_key),
    credit: str | None = Query(None, max_length=200),
    license: str | None = Query(None, max_length=40),
    source_url: str | None = Query(None, max_length=500, pattern=r"^https?://\S+$"),
):
    """Attach a photo (body: the image itself, JPEG, PNG, WebP or AVIF).

    ``credit``, ``license``, ``source_url``: whose picture it is, when it is not one's own (moving a
    household keeps the credits of pictures saved from Wikimedia Commons this way)."""
    given = {"credit": credit, "license": license, "source_url": source_url}
    photo, replayed = photo_service.add(ctx, recipe_id, data, key, given if any(given.values()) else None)
    _replayed(replayed, response)
    return photo


@router.post(
    "/recipes/{recipe_id}/photos/from-url",
    response_model=PhotoRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=NOT_IN_DEMO,
)
def add_photo_from_url(recipe_id: int, data: PhotoFromUrl, ctx: GroupContext = Depends(require_member)):
    """Take over the photo of the page the recipe was imported from."""
    return photo_service.add_from_url(ctx, recipe_id, data.url)


@router.delete("/recipes/{recipe_id}/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_photo(recipe_id: int, photo_id: int, ctx: GroupContext = Depends(require_member)):
    photo_service.delete(ctx, recipe_id, photo_id)


@router.post(
    "/recipes/{recipe_id}/share",
    response_model=ShareRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=NOT_IN_DEMO,
)
def share_recipe(recipe_id: int, response: Response, ctx: GroupContext = Depends(require_member)):
    """Give the recipe a link that shows it without an account (200 with the link it has already)."""
    link, existed = share_service.share(ctx, recipe_id)
    if existed:
        response.status_code = status.HTTP_200_OK
    return link


@router.delete("/recipes/{recipe_id}/share", status_code=status.HTTP_204_NO_CONTENT)
def unshare_recipe(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    """Take the link back; sharing again gives a new address."""
    share_service.unshare(ctx, recipe_id)


@router.get("/photos.zip")
def download_photos(ctx: GroupContext = Depends(require_member)):
    """All photos of the household in one ZIP, named by recipe."""
    filename = f"{APP_SLUG}-photos-{ctx.group.id}.zip"
    return StreamingResponse(
        photo_service.zip_stream(photo_service.zip_entries(ctx)),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"},
    )


@router.get("/photos/{file}")
def show_photo(
    file: str = PHOTO_FILE, size: Literal["full", "small"] = "full", ctx: GroupContext = Depends(require_member)
):
    """A photo by its random file name; the name never means another photo, so browsers may keep it."""
    return FileResponse(
        photo_service.file_of(ctx, file, size == "small"),
        media_type="image/jpeg",
        headers={
            "Content-Disposition": f'inline; filename="{file}"',
            "Content-Security-Policy": IMAGE_POLICY,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=31536000, immutable",
        },
    )
