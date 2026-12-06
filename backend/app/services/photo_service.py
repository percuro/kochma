"""Photos of recipes: every member may add and remove them, like the recipes themselves."""

import io
import zipfile
from collections.abc import Iterator
from pathlib import Path

from fastapi import status
from sqlalchemy import select

from app.config import get_max_photo_bytes, url_import_enabled
from app.errors import AppError
from app.models.product import Product
from app.models.recipe import MAX_PHOTOS_PER_RECIPE, Recipe, RecipePhoto
from app.services import idempotency, photo_store, recipe_service, safe_fetch
from app.services.access import GroupContext
from app.services.auth_service import utcnow
from app.services.photo_image import InvalidImage, normalise


def get_photo(ctx: GroupContext, photo_id: int) -> RecipePhoto:
    photo = ctx.db.scalar(select(RecipePhoto).where(RecipePhoto.id == photo_id, RecipePhoto.group_id == ctx.group.id))
    if photo is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "photo_not_found", "Photo not found")
    return photo


def photo_read(photo: RecipePhoto) -> dict:
    return {
        "id": photo.id,
        "file": photo.file,
        "width": photo.width,
        "height": photo.height,
        "credit": photo.credit,
        "license": photo.license,
        "source_url": photo.source_url,
    }


def add(
    ctx: GroupContext, recipe_id: int, data: bytes, key: str | None = None, credit: dict | None = None
) -> tuple[dict, bool]:
    """Attach a photo; returns it and whether an earlier request with ``key`` had attached it already.

    ``credit``: whose picture it is ({credit, license, source_url}), for one that is not the household's own."""
    if (earlier := idempotency.previous(ctx, key, "photo")) is not None:
        return photo_read(idempotency.load(ctx, earlier, get_photo)), True
    recipe = recipe_service.get_recipe(ctx, recipe_id)
    if len(recipe.photos) >= MAX_PHOTOS_PER_RECIPE:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "photo_count",
            f"At most {MAX_PHOTOS_PER_RECIPE} photos per recipe",
            max=MAX_PHOTOS_PER_RECIPE,
        )
    try:
        image, small, width, height = normalise(data)
    except InvalidImage:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "photo_invalid", "This is not a usable photo") from None
    file = photo_store.save(ctx.group.id, image, small)
    try:
        photo = RecipePhoto(
            group_id=ctx.group.id,
            recipe_id=recipe.id,
            position=max((other.position for other in recipe.photos), default=-1) + 1,
            file=file,
            bytes=len(image) + len(small),
            width=width,
            height=height,
            created_by=ctx.user.id,
            credit=((credit or {}).get("credit") or None) and credit["credit"][:200],
            license=((credit or {}).get("license") or None) and credit["license"][:40],
            source_url=((credit or {}).get("source_url") or None) and credit["source_url"][:500],
        )
        ctx.db.add(photo)
        recipe.updated_at = utcnow()
        ctx.db.flush()
        photo_id = idempotency.commit(ctx, key, "photo", photo.id)
    except BaseException:
        ctx.db.rollback()
        photo_store.remove(ctx.group.id, file)
        raise
    if photo_id != photo.id:
        # The same key arrived twice at the same time and the other request won
        photo_store.remove(ctx.group.id, file)
        return photo_read(get_photo(ctx, photo_id)), True
    return photo_read(photo), False


def add_from_url(ctx: GroupContext, recipe_id: int, url: str) -> dict:
    """Take over the photo of the page a recipe was imported from."""
    if not url_import_enabled():
        raise AppError(status.HTTP_404_NOT_FOUND, "import_off", "Importing from a web address is turned off")
    recipe_service.get_recipe(ctx, recipe_id)
    fetched = safe_fetch.fetch(url.strip(), max_bytes=get_max_photo_bytes(), accept="image/*")
    return add(ctx, recipe_id, fetched.body)[0]


def delete(ctx: GroupContext, recipe_id: int, photo_id: int) -> None:
    photo = get_photo(ctx, photo_id)
    if photo.recipe_id != recipe_id:
        raise AppError(status.HTTP_404_NOT_FOUND, "photo_not_found", "Photo not found")
    photo_store.remove_after_commit(ctx.db, [(photo.group_id, photo.file)])
    ctx.db.delete(photo)
    ctx.db.commit()


def file_of(ctx: GroupContext, file: str, small: bool) -> Path:
    known = ctx.db.scalar(select(RecipePhoto.id).where(RecipePhoto.file == file, RecipePhoto.group_id == ctx.group.id))
    if known is None:
        # The household's own photo of a product (app.services.product_picture)
        known = ctx.db.scalar(select(Product.id).where(Product.photo == file, Product.group_id == ctx.group.id))
    path = photo_store.path_of(ctx.group.id, file, small) if known is not None else None
    if path is None or not path.is_file():
        raise AppError(status.HTTP_404_NOT_FOUND, "photo_not_found", "Photo not found")
    return path


# ---------- Download of all photos ----------


class _Sink(io.RawIOBase):
    """A write-only stream collecting what zipfile writes, handed out chunk by chunk."""

    def __init__(self) -> None:
        self._chunks: list[bytes] = []

    def writable(self) -> bool:
        return True

    def write(self, data) -> int:
        self._chunks.append(bytes(data))
        return len(data)

    def take(self) -> bytes:
        data = b"".join(self._chunks)
        self._chunks.clear()
        return data


def zip_entries(ctx: GroupContext) -> list[tuple[str, Path]]:
    """(name in the archive, file) for every photo of the household: recipe-12-1.jpg, recipe-12-2.jpg,
    and product-7.jpg for a product's own photo."""
    rows = ctx.db.execute(
        select(RecipePhoto)
        .join(Recipe, Recipe.id == RecipePhoto.recipe_id)
        .where(RecipePhoto.group_id == ctx.group.id)
        .order_by(RecipePhoto.recipe_id, RecipePhoto.position, RecipePhoto.id)
    ).scalars()
    files: list[tuple[str, Path]] = []
    count: dict[int, int] = {}
    for photo in rows:
        number = count[photo.recipe_id] = count.get(photo.recipe_id, 0) + 1
        files.append((f"recipe-{photo.recipe_id}-{number}.jpg", photo_store.path_of(photo.group_id, photo.file)))
    products = ctx.db.execute(
        select(Product.id, Product.photo)
        .where(Product.group_id == ctx.group.id, Product.photo.is_not(None))
        .order_by(Product.id)
    )
    files.extend(
        (f"product-{product_id}.jpg", photo_store.path_of(ctx.group.id, file)) for product_id, file in products
    )
    return files


def zip_stream(files: list[tuple[str, Path]]) -> Iterator[bytes]:
    """A ZIP of the files, written while it is sent (photos are not compressed further)."""
    sink = _Sink()
    with zipfile.ZipFile(sink, "w", compression=zipfile.ZIP_STORED) as archive:
        for name, path in files:
            try:
                source = path.open("rb")
            except OSError:
                continue  # removed in the meantime
            with source, archive.open(name, "w", force_zip64=True) as target:
                while chunk := source.read(256 * 1024):
                    target.write(chunk)
                    yield sink.take()
            yield sink.take()
    yield sink.take()
