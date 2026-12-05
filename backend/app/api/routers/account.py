"""The logged-in account: password, e-mail address, devices, data export, deletion."""

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.dependencies.auth import require_user
from app.api.dependencies.demo import NOT_IN_DEMO
from app.config import APP_SLUG, password_login_enabled
from app.db.database import get_db
from app.errors import AppError
from app.models.user import User
from app.schemas.auth import DeletionPreview, EmailChange, PasswordChange, PasswordConfirmation, SessionRead
from app.schemas.security_log import OwnSecurityEventPage, OwnSecurityEventRead
from app.schemas.token import TokenCreate, TokenCreated, TokenRead
from app.services import security_log, token_service
from app.services.account_service import AccountService
from app.services.auth_service import clear_session_cookie
from app.services.invitation_service import InvitationService
from app.services.oidc_service import OidcService

router = APIRouter()


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def change_password(
    data: PasswordChange, request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)
):
    AccountService(db).change_password(
        user, data.current_password, data.new_password, request, request.state.session_id
    )


@router.delete("/password", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def remove_password(request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Log in with the OIDC provider only; needs a login at the provider in the last 10 minutes."""
    AccountService(db).remove_password(user, request.state.session_id)


@router.post("/email", status_code=status.HTTP_202_ACCEPTED, dependencies=NOT_IN_DEMO)
def change_email(
    data: EmailChange,
    request: Request,
    background: BackgroundTasks,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Sends a confirmation link to the new address; it replaces the old one once confirmed."""
    AccountService(db).confirm(user, data.password, request, request.state.session_id)
    InvitationService(db, background).request_email_change(user, data.email, request)
    return {"status": "accepted"}


@router.delete("/email/pending", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def cancel_email_change(user: User = Depends(require_user), db: Session = Depends(get_db)):
    InvitationService(db).cancel_email_change(user)


@router.delete("/email", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def remove_email(
    data: PasswordConfirmation, request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)
):
    """Without an address there is no "forgot password" by mail for this account."""
    AccountService(db).confirm(user, data.password, request, request.state.session_id)
    if user.email is not None:
        security_log.record(db, "account.email_removed", actor=user, target=user, commit=False)
    user.email = None
    db.commit()


@router.get("/sessions", response_model=list[SessionRead])
def list_sessions(request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    return AccountService(db).sessions(user, request.state.session_id)


@router.post("/sessions/revoke-others", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def revoke_other_sessions(request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    AccountService(db).revoke_other_sessions(user, request.state.session_id)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def revoke_session(
    session_id: int,
    request: Request,
    response: Response,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    AccountService(db).revoke_session(user, session_id)
    if session_id == request.state.session_id:
        clear_session_cookie(response)


@router.get("/export.json")
def export_account(user: User = Depends(require_user), db: Session = Depends(get_db)):
    return JSONResponse(
        AccountService(db).export(user),
        headers={"Content-Disposition": f'attachment; filename="{APP_SLUG}-my-data.json"'},
    )


@router.get("/deletion-preview", response_model=DeletionPreview)
def deletion_preview(user: User = Depends(require_user), db: Session = Depends(get_db)):
    return AccountService(db).deletion_preview(user)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def delete_account(
    data: PasswordConfirmation,
    request: Request,
    response: Response,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    AccountService(db).delete_own(user, data.password, request, response, request.state.session_id)


@router.delete("/oidc", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def unlink_oidc(
    data: PasswordConfirmation, request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)
):
    """Remove the link to the provider; only while the account can still log in with its password."""
    if not user.has_password or not password_login_enabled():
        raise AppError(
            status.HTTP_409_CONFLICT,
            "last_login_method",
            "Set a password first; without the provider this account could not log in",
        )
    AccountService(db).confirm(user, data.password, request, request.state.session_id)
    OidcService(db).unlink(user, actor=user)


@router.get("/security-log", response_model=OwnSecurityEventPage)
def own_security_log(
    before_id: int | None = Query(default=None, ge=1, description="next_before_id of the previous page"),
    limit: int = Query(default=20, ge=1, le=100),
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Logins, failed attempts and changes concerning the own account, newest first."""
    events = security_log.own_events(db, user, before_id=before_id, limit=limit + 1)
    more = len(events) > limit
    events = events[:limit]
    return OwnSecurityEventPage(
        events=[OwnSecurityEventRead.model_validate(security_log.own_view(event, user.id)) for event in events],
        next_before_id=events[-1].id if more else None,
    )


# ---------- Keys for other apps (with a session only: a key cannot reach these) ----------


@router.get("/tokens", response_model=list[TokenRead])
def list_tokens(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """The account's keys, the newest first, revoked ones included."""
    return token_service.list_tokens(db, user)


@router.post("/tokens", response_model=TokenCreated, status_code=status.HTTP_201_CREATED, dependencies=NOT_IN_DEMO)
def create_token(data: TokenCreate, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """A new key for one household; ``token`` is in this answer only."""
    return token_service.create(db, user, data.label, data.group_id, data.scopes, data.expires_in_days)


@router.delete("/tokens/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_token(token_id: int, user: User = Depends(require_user), db: Session = Depends(get_db)):
    token_service.revoke(db, user, token_id)
