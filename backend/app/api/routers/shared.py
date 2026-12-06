"""Public: a recipe behind a link someone shared. The link shows this one recipe and its photos."""

from typing import Literal

from fastapi import APIRouter, Depends, Path, Response
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.routers.recipes import IMAGE_POLICY, PHOTO_FILE
from app.db.database import get_db
from app.schemas.kitchen import SharedRecipe
from app.services import share_service

router = APIRouter()

TOKEN = Path(pattern=share_service.TOKEN_PATTERN)
# Nothing behind a link belongs in a search engine or travels on as a referrer
PRIVATE = {"X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer"}


@router.get("/{token}", response_model=SharedRecipe)
def read_shared(response: Response, token: str = TOKEN, db: Session = Depends(get_db)):
    response.headers.update({**PRIVATE, "Cache-Control": "no-store"})
    return share_service.public_read(share_service.find(db, token))


@router.get("/{token}/photos/{file}")
def show_shared_photo(
    token: str = TOKEN, file: str = PHOTO_FILE, size: Literal["full", "small"] = "full", db: Session = Depends(get_db)
):
    return FileResponse(
        share_service.photo_file(db, token, file, size == "small"),
        media_type="image/jpeg",
        headers={
            **PRIVATE,
            "Content-Disposition": f'inline; filename="{file}"',
            "Content-Security-Policy": IMAGE_POLICY,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        },
    )
