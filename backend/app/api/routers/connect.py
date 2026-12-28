from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.api.dependencies.auth import require_user
from app.db.database import get_db
from app.errors import AppError
from app.models.user import User
from app.schemas.connect import ConnectConfirm, ConnectConfirmed, Connected, ConnectExchange
from app.services import connect_service, token_service

router = APIRouter()


@router.post("", response_model=ConnectConfirmed)
def confirm(data: ConnectConfirm, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """The person agrees that the household's overview may act for them (with a session only)."""
    return ConnectConfirmed(redirect_to=connect_service.confirm(db, user, data))


@router.post("/token", response_model=Connected, status_code=status.HTTP_201_CREATED)
def exchange(data: ConnectExchange, request: Request, db: Session = Depends(get_db)):
    """The overview's server collects the key with the one-time code and the secret behind the
    challenge. Without a session: the two are the proof."""
    return connect_service.exchange(db, request, data.code, data.code_verifier)


@router.delete("/token", status_code=status.HTTP_204_NO_CONTENT)
def disconnect(request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """The key that asks ends itself, whatever it may do."""
    token = getattr(request.state, "api_token", None)
    if token is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "token_not_found", "This address is for a key")
    token_service.revoke(db, user, token.id)
