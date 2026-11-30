"""Recipes with their photos, the import from a web address, and what cooking leaves behind."""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Path, Request, Response, status
from fastapi.responses import FileResponse, StreamingResponse

from app.api.dependencies.clock import get_group_today
from app.api.dependencies.group import require_member
from app.config import APP_SLUG, get_max_photo_bytes
from app.errors import AppError
from app.schemas.kitchen import (
    Cooked,
    ImportUrl,
    ParsedLineRead,
    ParseRequest,
    PhotoFromUrl,
    PhotoRead,
    RecipeDraft,
    RecipeRead,
    RecipeSummary,
    RecipeWrite,
    ShoppingAdded,
    ToShopping,
)
from app.services import photo_service, recipe_import, recipe_service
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


@router.get("/recipes/{recipe_id}", response_model=RecipeRead)
def read_recipe(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    return recipe_service.recipe_read(ctx, recipe_service.get_recipe(ctx, recipe_id))


@router.put("/recipes/{recipe_id}", response_model=RecipeRead)
def update_recipe(recipe_id: int, data: RecipeWrite, ctx: GroupContext = Depends(require_member)):
    return recipe_service.update_recipe(ctx, recipe_id, data)


@router.delete("/recipes/{recipe_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recipe(recipe_id: int, ctx: GroupContext = Depends(require_member)):
    recipe_service.delete_recipe(ctx, recipe_id)


@router.post("/recipes/{recipe_id}/cooked", response_model=RecipeRead)
def mark_cooked(
    recipe_id: int,
    data: Cooked | None = None,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    return recipe_service.mark_cooked(ctx, recipe_id, today, data.servings if data else None)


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


@router.post("/recipes/{recipe_id}/photos", response_model=PhotoRead, status_code=status.HTTP_201_CREATED)
def add_photo(
    recipe_id: int,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    data: bytes = Depends(photo_body),
    key: str | None = Depends(idempotency_key),
):
    """Attach a photo (body: the image itself, JPEG, PNG, WebP or AVIF)."""
    photo, replayed = photo_service.add(ctx, recipe_id, data, key)
    _replayed(replayed, response)
    return photo


@router.post("/recipes/{recipe_id}/photos/from-url", response_model=PhotoRead, status_code=status.HTTP_201_CREATED)
def add_photo_from_url(recipe_id: int, data: PhotoFromUrl, ctx: GroupContext = Depends(require_member)):
    """Take over the photo of the page the recipe was imported from."""
    return photo_service.add_from_url(ctx, recipe_id, data.url)


@router.delete("/recipes/{recipe_id}/photos/{photo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_photo(recipe_id: int, photo_id: int, ctx: GroupContext = Depends(require_member)):
    photo_service.delete(ctx, recipe_id, photo_id)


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
