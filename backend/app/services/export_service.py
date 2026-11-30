"""Everything a household keeps, as one JSON document (the photos come as a ZIP beside it)."""

from sqlalchemy import select

from app import __version__
from app.models.product import Product, Unit
from app.models.recipe import CookLog
from app.services import recipe_service, shopping_service
from app.services.access import GroupContext
from app.services.auth_service import utcnow
from app.services.catalog_service import list_aisles, unit_read

EXPORT_FORMAT = "household-export/1"


def _amount(value) -> str | None:
    return None if value is None else str(value)


def _plain(value):
    """Amounts as text ("3/2"), dates as ISO text."""
    if isinstance(value, dict):
        return {key: _plain(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_plain(item) for item in value]
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if hasattr(value, "numerator") and not isinstance(value, (int, bool)):
        return _amount(value)
    return value


def household(ctx: GroupContext) -> dict:
    gid = ctx.group.id
    recipes = ctx.db.scalars(recipe_service._query(ctx)).all()
    return _plain(
        {
            "format": EXPORT_FORMAT,
            "app_version": __version__,
            "exported_at": utcnow(),
            "household": {"name": ctx.group.name, "timezone": ctx.group.timezone, "language": ctx.group.language},
            "units": [unit_read(unit) for unit in ctx.db.scalars(select(Unit).where(Unit.group_id == gid))],
            "aisles": [{"id": aisle.id, "name": aisle.name, "position": aisle.position} for aisle in list_aisles(ctx)],
            "products": [
                {"id": product.id, "name": product.name, "aisle_id": product.aisle_id}
                for product in ctx.db.scalars(select(Product).where(Product.group_id == gid).order_by(Product.id))
            ],
            "recipes": [recipe_service.recipe_read(ctx, recipe) for recipe in recipes],
            "cook_log": [
                {"recipe_id": row.recipe_id, "cooked_on": row.cooked_on, "servings": row.servings}
                for row in ctx.db.scalars(select(CookLog).where(CookLog.group_id == gid).order_by(CookLog.id))
            ],
            "shopping_list": shopping_service.list_items(ctx)["items"],
        }
    )
