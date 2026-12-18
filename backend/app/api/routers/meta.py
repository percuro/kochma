from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app import __version__
from app.config import (
    barcode_lookup_enabled,
    demo_mode,
    get_inactive_delete_months,
    get_oidc_settings,
    get_operator_links,
    get_registration_mode,
    get_vorzimma_url,
    mail_enabled,
    password_login_enabled,
    recipe_sharing_enabled,
    url_import_enabled,
)
from app.db.database import get_db
from app.schemas.invitation import DemoMeta, MetaRead
from app.schemas.oidc import OidcMeta
from app.services import push, recipe_ai, setup_service, web_sources
from app.services.demo_service import DEMO_PASSWORD, DEMO_USERNAME
from app.services.limits import limits

router = APIRouter()


@router.get("/meta", response_model=MetaRead)
def meta(db: Session = Depends(get_db)):
    """Public facts the app needs: registration mode, operator links, limits, e-mail, Web Push."""
    oidc = get_oidc_settings()
    return MetaRead(
        version=__version__,
        registration=get_registration_mode(),
        setup_needed=setup_service.needs_setup(db),
        links=get_operator_links(),
        limits=limits(),
        mail=mail_enabled(),
        vapid_public_key=push.vapid_public_key(db),
        inactive_delete_months=get_inactive_delete_months(),
        password_login=password_login_enabled(),
        oidc=OidcMeta(label=oidc.label) if oidc is not None else None,
        vorzimma_url=get_vorzimma_url(),
        url_import=url_import_enabled(),
        ai_import=recipe_ai.enabled(),
        barcode_lookup=barcode_lookup_enabled(),
        recipe_sharing=recipe_sharing_enabled(),
        web_sources=web_sources.enabled(),
        demo=DemoMeta(username=DEMO_USERNAME, password=DEMO_PASSWORD) if demo_mode() else None,
    )
