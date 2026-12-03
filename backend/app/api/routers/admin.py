"""Instance administration (users with the role admin)."""

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.dependencies.auth import require_admin
from app.config import get_security_log_days
from app.db.database import get_db
from app.models.user import User
from app.repositories.auth_repository import AuthRepository
from app.schemas.admin import AdminUserRead, AdminUserUpdate
from app.schemas.invitation import InvitationCreate, InvitationCreated, InvitationRead, PasswordResetCreate
from app.schemas.security_log import SecurityEventPage, SecurityEventRead
from app.schemas.web import WebRefreshOutcome, WebSourceRead
from app.services import security_log, web_sources
from app.services.admin_service import AdminService
from app.services.auth_service import utcnow
from app.services.invitation_service import InvitationService
from app.services.oidc_service import OidcService

router = APIRouter()


@router.get("/users", response_model=list[AdminUserRead])
def list_users(db: Session = Depends(get_db)):
    return AdminService(db).list_users()


@router.patch("/users/{user_id}", response_model=AdminUserRead)
def update_user(
    user_id: int, data: AdminUserUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)
):
    return AdminService(db).update_user(admin, user_id, data)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    AdminService(db).delete_user(admin, user_id)


@router.delete("/users/{user_id}/oidc", status_code=status.HTTP_204_NO_CONTENT)
def unlink_oidc(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Remove an account's link to the provider (e.g. a lost provider account) and log it out everywhere.

    It logs in again with its password, or a password-reset link."""
    user = AdminService(db).get_user(user_id)
    OidcService(db).unlink(user, actor=admin)
    AuthRepository(db).delete_sessions(user.id)


@router.post("/users/{user_id}/password-reset", response_model=InvitationCreated, status_code=status.HTTP_201_CREATED)
def create_password_reset(
    user_id: int,
    request: Request,
    background: BackgroundTasks,
    data: PasswordResetCreate | None = None,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """A one-time link with which the person sets a new password. Admins never see or set passwords.

    With send_email the link also goes to the account's confirmed address.
    """
    target = AdminService(db).get_user(user_id)
    send = bool(data and data.send_email)
    return InvitationService(db, background).create_password_reset(admin, target, send_email=send, request=request)


@router.post("/invitations", response_model=InvitationCreated, status_code=status.HTTP_201_CREATED)
def create_invitation(
    data: InvitationCreate,
    request: Request,
    background: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return InvitationService(db, background).create_signup(admin, data.role, data.note, data.email, request)


@router.get("/invitations", response_model=list[InvitationRead])
def list_invitations(db: Session = Depends(get_db)):
    return InvitationService(db).list_open()


@router.delete("/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_invitation(invitation_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    InvitationService(db).revoke(invitation_id, admin)


@router.get("/security-log", response_model=SecurityEventPage)
def list_security_log(
    before_id: int | None = Query(default=None, ge=1, description="next_before_id of the previous page"),
    limit: int = Query(default=50, ge=1, le=200),
    user_id: int | None = Query(default=None, ge=1, description="entries where this account acted or was the target"),
    failures: bool = Query(default=False, description="only failed attempts and blocks"),
    db: Session = Depends(get_db),
):
    """Logins and changes to accounts, newest first. Kept for SECURITY_LOG_DAYS."""
    events = security_log.list_events(db, before_id=before_id, limit=limit + 1, user_id=user_id, failures=failures)
    more = len(events) > limit
    events = events[:limit]
    return SecurityEventPage(
        events=[
            SecurityEventRead.model_validate({**_columns(event), "details": security_log.details_of(event)})
            for event in events
        ],
        next_before_id=events[-1].id if more else None,
        retention_days=get_security_log_days(),
    )


def _columns(event) -> dict:
    return {
        "id": event.id,
        "created_at": event.created_at,
        "event": event.event,
        "actor_user_id": event.actor_user_id,
        "actor_username": event.actor_username,
        "target_user_id": event.target_user_id,
        "target_username": event.target_username,
        "ip_prefix": event.ip_prefix,
    }


@router.get("/web-sources", response_model=list[WebSourceRead])
def list_web_sources(db: Session = Depends(get_db)):
    """The sites of WEB_SOURCES and how their last reading went."""
    return web_sources.overview(db)


@router.post("/web-sources/refresh", response_model=list[WebRefreshOutcome])
def refresh_web_sources(db: Session = Depends(get_db)):
    """Read every site now, whether it is due or not (and a few titles of each sitemap)."""
    return [vars(outcome) for outcome in web_sources.run_round(db, utcnow(), force=True)]
