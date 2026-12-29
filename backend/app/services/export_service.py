"""Everything a household keeps, as one JSON document (the photos come as a ZIP beside it)."""

from sqlalchemy import select

from app import __version__
from app.models.plan import PlanEntry
from app.models.product import Product, Unit
from app.models.recipe import CookLog
from app.models.stock import StockEntry, StockLog
from app.models.web import WebSourceHidden
from app.services import (
    barcode_service,
    plan_service,
    recipe_service,
    shopping_service,
    staple_service,
    stock_service,
    store_service,
    taste_service,
)
from app.services.access import GroupContext
from app.services.auth_service import utcnow
from app.services.catalog_service import list_aisles, product_read, unit_read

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
    stock = stock_service.coverage(ctx)
    tastes = taste_service.conflicts(ctx)
    cooked = recipe_service._cooked(ctx)
    ratings = recipe_service._ratings(ctx)
    products = list(ctx.db.scalars(select(Product).where(Product.group_id == gid).order_by(Product.id)))
    groups = taste_service.groups_of(ctx, products)
    entries = ctx.db.scalars(select(StockEntry).where(StockEntry.group_id == gid).order_by(StockEntry.id))
    journal = ctx.db.scalars(select(StockLog).where(StockLog.group_id == gid).order_by(StockLog.id))
    return _plain(
        {
            "format": EXPORT_FORMAT,
            "app_version": __version__,
            "exported_at": utcnow(),
            "household": {
                "name": ctx.group.name,
                "timezone": ctx.group.timezone,
                "language": ctx.group.language,
                "currency": ctx.group.currency,
                "weekly_budget_cents": ctx.group.weekly_budget_cents,
                "uses_pantry": ctx.group.uses_pantry,
                "uses_costs": ctx.group.uses_costs,
                "uses_nutrition": ctx.group.uses_nutrition,
            },
            # "key": which unit of the app's own it is (g, tbsp, piece …); None for a household's own
            "units": [
                {**unit_read(unit), "key": unit.key}
                for unit in ctx.db.scalars(select(Unit).where(Unit.group_id == gid).order_by(Unit.id))
            ],
            "aisles": [{"id": aisle.id, "name": aisle.name, "position": aisle.position} for aisle in list_aisles(ctx)],
            "locations": [stock_service.location_read(location) for location in stock_service.list_locations(ctx)],
            "products": [
                {
                    **product_read(product),
                    "units": [{"unit_id": own.unit_id, "amount": own.amount} for own in product.units],
                    # The leftovers of this recipe, counted in portions
                    "leftover_recipe_id": product.leftover_recipe_id,
                    # Its food groups (for dislikes and allergies); said by the household when food_groups_set
                    "food_groups": groups[product.id],
                }
                for product in products
            ],
            "product_codes": [
                {"code": row["code"], "product_id": row["product"]["id"], "amount": row["amount"], "unit": row["unit"]}
                for row in barcode_service.list_codes(ctx)
            ],
            "stock": [
                {
                    "id": entry.id,
                    "product_id": entry.product_id,
                    "location_id": entry.location_id,
                    "amount": entry.amount,
                    "bought_amount": entry.bought_amount,
                    "best_before": entry.best_before,
                    "opened_on": entry.opened_on,
                    "frozen_on": entry.frozen_on,
                    "created_at": entry.created_at,
                }
                for entry in entries
            ],
            "stock_log": [
                {
                    "batch": line.batch,
                    "kind": line.kind,
                    "product_id": line.product_id,
                    "entry_id": line.entry_id,
                    "change": line.change,
                    "presence": line.presence,
                    "location_id": line.location_id,
                    "best_before": line.best_before,
                    "opened_on": line.opened_on,
                    "frozen_on": line.frozen_on,
                    "bought_amount": line.bought_amount,
                    "price_cents": line.price_cents,
                    "recipe_id": line.recipe_id,
                    "created_at": line.created_at,
                    "undone_at": line.undone_at,
                }
                for line in journal
            ],
            "recipes": [
                recipe_service.recipe_read(ctx, recipe, stock, tastes, export=True, cooked=cooked, ratings=ratings)
                for recipe in recipes
            ],
            # Ratings belong to people: kept with the name, not taken over by an import
            "ratings": [
                {"recipe_id": recipe_id, "name": item["name"], "stars": item["stars"]}
                for recipe_id, items in sorted(ratings.items())
                for item in items
            ],
            "cook_log": [
                {"recipe_id": row.recipe_id, "cooked_on": row.cooked_on, "servings": row.servings, "note": row.note}
                for row in ctx.db.scalars(select(CookLog).where(CookLog.group_id == gid).order_by(CookLog.id))
            ],
            "shopping_list": shopping_service.list_items(ctx)["items"],
            # The shops with their own order of the aisles, and what goes on the list by itself
            "stores": store_service.export_rows(ctx),
            "staples": staple_service.export_rows(ctx),
            "meal_slots": [plan_service.slot_read(slot) for slot in plan_service.list_slots(ctx)],
            # Who eats with the household and what they avoid. Members' dislikes are theirs: like
            # ratings, they are not taken over by an import; people without a login are
            "eaters": [
                {
                    "id": eater["id"],
                    "name": eater["name"],
                    "member": eater["member"],
                    "dislikes": [
                        {"product_id": row["product_id"], "food_group": row["food_group"], "level": row["level"]}
                        for row in eater["dislikes"]
                    ],
                }
                for eater in taste_service.list_eaters(ctx)
            ],
            # Sites of WEB_SOURCES the household does not want to see (the links are not the household's)
            "web_sources_hidden": sorted(
                ctx.db.scalars(select(WebSourceHidden.source).where(WebSourceHidden.group_id == gid))
            ),
            "meal_plan": [
                {
                    "id": entry.id,
                    "day": entry.day,
                    "slot_id": entry.slot_id,
                    "position": entry.position,
                    "kind": entry.kind,
                    "recipe_id": entry.recipe_id,
                    "title": entry.title,
                    "product_id": entry.product_id,
                    "amount": entry.amount,
                    "unit_id": entry.unit_id,
                    "servings": entry.servings,
                    "note": entry.note,
                    "done_at": entry.done_at,
                    "shopped_at": entry.shopped_at,
                    # Meal prep: the entry the leftovers are cooked in, and portions frozen beyond the meals
                    "prep_entry_id": entry.prep_entry_id,
                    "freeze": entry.freeze,
                }
                for entry in ctx.db.scalars(
                    select(PlanEntry).where(PlanEntry.group_id == gid).order_by(PlanEntry.day, PlanEntry.id)
                )
            ],
        }
    )
