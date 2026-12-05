from datetime import date

from fastapi import APIRouter, BackgroundTasks, Depends, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.dependencies.auth import require_user
from app.api.dependencies.clock import Clock, get_clock, get_group_today
from app.api.dependencies.demo import NOT_IN_DEMO
from app.api.dependencies.group import require_member
from app.config import APP_SLUG
from app.db.database import get_db
from app.errors import AppError
from app.schemas.audit import AuditRead
from app.schemas.group import GroupCreate, GroupDelete, GroupRead, GroupUpdate, InviteCreate, MemberUpdate
from app.schemas.household_import import ImportDone, ImportPreview
from app.schemas.invitation import GroupInviteCreated
from app.services import audit_service, export_service, group_service, household_import
from app.services.access import GroupContext, load_group_context
from app.services.client_address import client_ip
from app.services.invitation_service import InvitationService
from app.services.mail import check_account_quota, require_mail

router = APIRouter()


@router.post("", response_model=GroupRead, status_code=status.HTTP_201_CREATED, dependencies=NOT_IN_DEMO)
def create_group(
    data: GroupCreate, user=Depends(require_user), db: Session = Depends(get_db), clock: Clock = Depends(get_clock)
):
    group = group_service.create_group(db, user, data.name, data.language)
    return group_service.group_read(load_group_context(db, user, group.id), clock.today(group.timezone))


async def export_file(request: Request) -> bytes:
    """The body: an export file, read in pieces up to its own limit (it may be larger than 1 MB)."""
    maximum = household_import.MAX_IMPORT_BYTES
    too_large = AppError(
        status.HTTP_413_CONTENT_TOO_LARGE, "import_too_large", "The file is too large", max_kb=maximum // 1024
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


@router.post("/import/preview", response_model=ImportPreview, dependencies=NOT_IN_DEMO)
def preview_import(user=Depends(require_user), raw: bytes = Depends(export_file)):
    """What a household export holds (body: the file as exported). Nothing is saved."""
    # The account is checked first: a stranger does not get to upload 20 MB
    return household_import.preview(household_import.parse(raw))


@router.post("/import", response_model=ImportDone, status_code=status.HTTP_201_CREATED, dependencies=NOT_IN_DEMO)
def import_household(user=Depends(require_user), raw: bytes = Depends(export_file), db: Session = Depends(get_db)):
    """A new household from an export file, with the person as its admin. Photos follow one by one
    (``recipes`` maps the file's recipe IDs to the new ones)."""
    return household_import.import_household(db, user, household_import.parse(raw))


@router.get("/{group_id}", response_model=GroupRead)
def read_group(ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)):
    return group_service.group_read(ctx, today)


@router.patch("/{group_id}", response_model=GroupRead)
def update_group(data: GroupUpdate, ctx: GroupContext = Depends(require_member), clock: Clock = Depends(get_clock)):
    group_service.update_group(ctx, data)
    return group_service.group_read(ctx, clock.today(ctx.group.timezone))


@router.patch("/{group_id}/members/{user_id}", response_model=GroupRead, dependencies=NOT_IN_DEMO)
def update_member(
    user_id: int,
    data: MemberUpdate,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    group_service.update_member(ctx, user_id, data.role, data.active)
    return group_service.group_read(ctx, today)


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=NOT_IN_DEMO)
def delete_group(data: GroupDelete, ctx: GroupContext = Depends(require_member)):
    """Deletes the household with everything in it (household admins only)."""
    group_service.delete_group(ctx, data.name)


@router.post(
    "/{group_id}/invites",
    response_model=GroupInviteCreated,
    status_code=status.HTTP_201_CREATED,
    dependencies=NOT_IN_DEMO,
)
def create_invite(
    request: Request,
    background: BackgroundTasks,
    data: InviteCreate | None = None,
    ctx: GroupContext = Depends(require_member),
):
    """A link anyone can use once to join; optionally sent by e-mail."""
    email = data.email if data else None
    if email:
        require_mail()
        ctx.require_admin()
        check_account_quota(ctx.user.id, client_ip(request))
    created = group_service.create_invite(ctx, email)
    if email:
        InvitationService(ctx.db, background).send_group_invite(ctx.user, ctx.group, created, email, request)
    return {**created, "email_sent": bool(email)}


@router.get("/{group_id}/export.json")
def export_household(ctx: GroupContext = Depends(require_member)):
    """Everything the household keeps as one JSON document; the photos are in photos.zip."""
    return JSONResponse(
        export_service.household(ctx),
        headers={
            "Content-Disposition": f'attachment; filename="{APP_SLUG}-household-{ctx.group.id}.json"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/{group_id}/audit", response_model=list[AuditRead])
def audit(ctx: GroupContext = Depends(require_member)):
    return audit_service.list_entries(ctx)
