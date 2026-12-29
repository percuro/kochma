"""A household from its export file ("household-export/1"), e.g. when moving to another instance.

The import makes a new household with the importing person as its admin. Everything gets new
IDs; the file's IDs only connect its rows, and a row that points to something the file does not
have is refused. What belongs to people stays behind: the other members (they join by link),
the ratings, what members avoid, the household's log. People without a login (children) come
along with what they avoid. What was done by someone (cooked, booked, written on the list)
is kept under the importing person. Photos come afterwards, one by one from photos.zip, through
the usual upload (the answer maps the file's recipe IDs to the new ones).
"""

import json
from datetime import UTC, datetime

from fastapi import status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.config import is_valid_timezone
from app.errors import AppError
from app.models.group import ROLE_ADMIN, Group, Membership
from app.models.plan import MEAL_KINDS, MealSlot, PlanEntry
from app.models.product import Aisle, Location, Product, ProductCode, ProductUnit, Unit
from app.models.recipe import CookLog, Ingredient, Recipe, RecipeTag, Step
from app.models.shopping import ShoppingItem, Staple, Store, StoreAisle
from app.models.stock import StockEntry, StockLog
from app.models.taste import Dislike, Eater, ProductFoodGroup
from app.models.user import User
from app.models.web import WebSourceHidden
from app.schemas.household_import import FORMAT, HouseholdExportFile, ImportCounts
from app.services import cost_service, food_groups, nutrition_data, product_picture, taste_service, unit_catalog
from app.services.auth_service import utcnow
from app.services.ingredient_parser import clean, name_key, unit_key
from app.services.limits import check_new_group
from app.services.stock_service import leftover_key

# Years of a busy household; the export of 400 recipes with a full pantry is about 2 MB
MAX_IMPORT_BYTES = 20 * 1024 * 1024


def invalid(where: str, message: str = "The file is not a valid household export") -> AppError:
    return AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "import_invalid", f"{message} ({where})", where=where)


def parse(raw: bytes) -> HouseholdExportFile:
    try:
        data = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise invalid("json", "The file is not JSON") from exc
    if not isinstance(data, dict):
        raise invalid("json")
    found = data.get("format")
    if found != FORMAT:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "import_format",
            f"Expected a file in the format {FORMAT}",
            expected=FORMAT,
            found=found if isinstance(found, str) else None,
        )
    try:
        return HouseholdExportFile.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        raise invalid(".".join(str(part) for part in first["loc"]) or "file") from exc


def counts(data: HouseholdExportFile) -> ImportCounts:
    return ImportCounts(
        recipes=len(data.recipes),
        photos=sum(len(recipe.photos) for recipe in data.recipes),
        products=sum(1 for product in data.products if product.leftover_recipe_id is None),
        stock=len(data.stock),
        shopping=len(data.shopping_list),
        plan=len(data.meal_plan),
    )


def preview(data: HouseholdExportFile) -> dict:
    # A dry run of the references, without writing anything
    _Ids.check(data)
    return {
        "name": data.household.name,
        "app_version": data.app_version,
        "exported_at": data.exported_at,
        "counts": counts(data),
        "ratings_left_out": len(data.ratings),
        "dislikes_left_out": sum(len(eater.dislikes) for eater in data.eaters if eater.member),
    }


class _Ids:
    """File ID -> new row, per kind; a reference to an ID the file does not have is refused."""

    def __init__(self):
        self.maps: dict[str, dict[int, object]] = {}

    def put(self, kind: str, file_id: int, row, where: str) -> None:
        rows = self.maps.setdefault(kind, {})
        if file_id in rows:
            raise invalid(f"{where}.id", "An ID appears twice")
        rows[file_id] = row

    def get(self, kind: str, file_id: int | None, where: str, optional: bool = True):
        if file_id is None:
            if optional:
                return None
            raise invalid(where)
        row = self.maps.get(kind, {}).get(file_id)
        if row is None:
            raise invalid(where, "The file refers to something it does not contain")
        return row

    @classmethod
    def check(cls, data: HouseholdExportFile) -> None:
        ids = cls()
        for kind, rows in (
            ("unit", data.units),
            ("aisle", data.aisles),
            ("location", data.locations),
            ("slot", data.meal_slots),
            ("product", data.products),
            ("recipe", data.recipes),
        ):
            for index, row in enumerate(rows):
                ids.put(kind, row.id, True, f"{kind}s[{index}]")
        for index, product in enumerate(data.products):
            where = f"products[{index}]"
            ids.get("aisle", product.aisle_id, f"{where}.aisle_id")
            ids.get("location", product.location_id, f"{where}.location_id")
            ids.get("unit", product.stock_unit.id if product.stock_unit else None, f"{where}.stock_unit")
            ids.get("recipe", product.leftover_recipe_id, f"{where}.leftover_recipe_id")
            for number, own in enumerate(product.units):
                ids.get("unit", own.unit_id, f"{where}.units[{number}].unit_id", optional=False)
        for index, eater in enumerate(data.eaters):
            for number, row in enumerate(eater.dislikes):
                ids.get("product", row.product_id, f"eaters[{index}].dislikes[{number}].product_id")
        plan_ids = {row.id for row in data.meal_plan if row.id is not None}
        for index, row in enumerate(data.meal_plan):
            if row.prep_entry_id is not None and row.prep_entry_id not in plan_ids:
                raise invalid(f"meal_plan[{index}].prep_entry_id", "The file refers to something it does not contain")
        for index, recipe in enumerate(data.recipes):
            for number, line in enumerate(recipe.ingredients):
                where = f"recipes[{index}].ingredients[{number}]"
                ids.get("product", line.product.id, f"{where}.product", optional=False)
                ids.get("unit", line.unit.id if line.unit else None, f"{where}.unit")
        # (list, field, kind, whether it must be there)
        for name, rows, references in (
            ("product_codes", data.product_codes, (("product_id", "product", True),)),
            ("stock", data.stock, (("product_id", "product", True), ("location_id", "location", False))),
            (
                "stock_log",
                data.stock_log,
                (("product_id", "product", True), ("location_id", "location", False), ("recipe_id", "recipe", False)),
            ),
            ("cook_log", data.cook_log, (("recipe_id", "recipe", True),)),
            (
                "meal_plan",
                data.meal_plan,
                (
                    ("slot_id", "slot", False),
                    ("recipe_id", "recipe", False),
                    ("product_id", "product", False),
                    ("unit_id", "unit", False),
                ),
            ),
        ):
            for index, row in enumerate(rows):
                for field, kind, required in references:
                    ids.get(kind, getattr(row, field), f"{name}[{index}].{field}", optional=not required)
        for index, item in enumerate(data.shopping_list):
            ids.get("product", item.product.id, f"shopping_list[{index}].product", optional=False)
            ids.get("unit", item.unit.id if item.unit else None, f"shopping_list[{index}].unit")
            ids.get("recipe", item.recipe.id if item.recipe else None, f"shopping_list[{index}].recipe")
        for index, store in enumerate(data.stores):
            for number, placed in enumerate(store.aisles):
                ids.get("aisle", placed.aisle_id, f"stores[{index}].aisles[{number}].aisle_id", optional=False)
        for index, staple in enumerate(data.staples):
            ids.get("product", staple.product_id, f"staples[{index}].product_id", optional=False)
            ids.get("unit", staple.unit_id, f"staples[{index}].unit_id")


def _unit_key_of(row) -> str | None:
    """The app's own unit this is (older files did not say): by its name, kind and factor."""
    if row.key:
        return row.key if row.key in unit_catalog.BY_KEY else None
    entry = unit_catalog.BY_ALIAS.get(unit_key(row.name))
    if entry is not None and entry.kind == row.kind and entry.factor == row.factor:
        return entry.key
    return None


def _naive(value: datetime | None) -> datetime | None:
    """Naive UTC, like the rest of the database (the export writes it so)."""
    if value is None or value.tzinfo is None:
        return value
    return value.astimezone(UTC).replace(tzinfo=None)


def import_household(db: Session, user: User, data: HouseholdExportFile) -> dict:
    """Make the new household in one transaction: either all of it or nothing."""
    _Ids.check(data)
    check_new_group(db, user.id)
    try:
        group, recipes, products = _create(db, user, data)
        db.commit()
    except BaseException:
        db.rollback()
        raise
    credits = {
        f"{row.id}-{number}": {"credit": photo.credit, "license": photo.license, "source_url": photo.source_url}
        for row in data.recipes
        for number, photo in enumerate(row.photos, start=1)
        if photo.credit or photo.license or photo.source_url
    }
    return {
        "group_id": group.id,
        "counts": counts(data),
        "recipes": recipes,
        "photo_credits": credits,
        "products": products,
    }


def _create(db: Session, user: User, data: HouseholdExportFile) -> tuple[Group, dict[int, int], dict[int, int]]:
    now = utcnow()
    source = data.household
    timezone = source.timezone if source.timezone and is_valid_timezone(source.timezone) else None
    group = Group(
        name=clean(source.name),
        timezone=timezone,
        language=source.language if source.language in ("de", "en") else "en",
        currency=source.currency if source.currency in cost_service.CURRENCIES else "EUR",
        weekly_budget_cents=source.weekly_budget_cents,
        uses_pantry=source.uses_pantry,
        uses_costs=source.uses_costs,
        uses_nutrition=source.uses_nutrition,
    )
    db.add(group)
    db.flush()
    gid = group.id
    db.add(Membership(group_id=gid, user_id=user.id, role=ROLE_ADMIN))
    taste_service.add_member(db, gid, user.id)
    ids = _Ids()

    for index, row in enumerate(data.units):
        unit = Unit(
            group_id=gid,
            name=clean(row.name),
            plural=clean(row.plural) if row.plural else None,
            name_key=unit_key(row.name),
            key=_unit_key_of(row),
            kind=row.kind,
            factor=row.factor,
        )
        db.add(unit)
        ids.put("unit", row.id, unit, f"units[{index}]")
    for kind, model, rows in (("aisle", Aisle, data.aisles), ("location", Location, data.locations)):
        for index, row in enumerate(rows):
            fields = {"frozen": row.frozen} if kind == "location" else {}
            item = model(group_id=gid, name=clean(row.name), position=row.position, **fields)
            db.add(item)
            ids.put(kind, row.id, item, f"{kind}s[{index}]")
    for index, row in enumerate(data.meal_slots):
        slot = MealSlot(group_id=gid, name=clean(row.name), position=row.position, kind=row.kind)
        db.add(slot)
        ids.put("slot", row.id, slot, f"meal_slots[{index}]")
    db.flush()

    def product_of(row, index: int, key: str) -> Product:
        stock_unit = ids.get("unit", row.stock_unit.id if row.stock_unit else None, f"products[{index}].stock_unit")
        product = Product(
            group_id=gid,
            name=clean(row.name),
            name_key=key,
            singular=clean(row.singular) if row.singular else None,
            plural=clean(row.plural) if row.plural else None,
            aisle_id=getattr(ids.get("aisle", row.aisle_id, f"products[{index}].aisle_id"), "id", None),
            tracked=row.tracked,
            presence_only=row.presence_only,
            stock_unit_id=stock_unit.id if stock_unit else None,
            min_amount=row.min_amount,
            location_id=getattr(ids.get("location", row.location_id, f"products[{index}].location_id"), "id", None),
            shelf_days=row.shelf_days,
            times_bought=row.times_bought,
        )
        if row.price_cents is not None and row.price_amount:
            product.price_cents, product.price_amount = row.price_cents, row.price_amount
        if row.emoji and product_picture.is_emoji(row.emoji):
            product.emoji = row.emoji
        if row.nutrition_set:
            # A code this version's table does not have is kept as "no values" rather than refused
            known_code = row.nutrition_code == nutrition_data.NOTHING or nutrition_data.food(row.nutrition_code)
            product.nutrition_set = True
            product.nutrition_code = row.nutrition_code if known_code else None
        db.add(product)
        ids.put("product", row.id, product, f"products[{index}]")
        return product

    # Products first; the leftovers of a recipe need the recipe
    seen: set[str] = set()
    for index, row in enumerate(data.products):
        if row.leftover_recipe_id is not None:
            continue
        key = name_key(row.name)
        if key in seen:
            raise invalid(f"products[{index}].name", "A product name appears twice")
        seen.add(key)
        product_of(row, index, key)
    db.flush()

    recipes: dict[int, int] = {}
    for index, row in enumerate(data.recipes):
        recipe = Recipe(
            group_id=gid,
            title=clean(row.title),
            description=row.description,
            servings=row.servings,
            prep_minutes=row.prep_minutes,
            cook_minutes=row.cook_minutes,
            source_url=row.source_url,
            source_name=row.source_name,
            source_license=row.source_license,
            source_credit=row.source_credit,
            source_note=row.source_note,
            catalog_id=row.catalog_id,
            notes=row.notes,
            prep_ahead=row.prep_ahead,
            meals=",".join(meal for meal in MEAL_KINDS if meal in row.meals) or None,
            created_by=user.id,
            created_at=_naive(row.created_at) or now,
            updated_at=now,
        )
        where = f"recipes[{index}]"
        recipe.ingredients = [
            Ingredient(
                group_id=gid,
                position=position,
                section=line.section,
                amount=line.amount,
                unit_id=getattr(ids.get("unit", line.unit.id if line.unit else None, f"{where}.unit"), "id", None),
                product_id=ids.get("product", line.product.id, f"{where}.ingredients[{position}]", False).id,
                note=line.note,
            )
            for position, line in enumerate(row.ingredients)
        ]
        recipe.steps = [Step(group_id=gid, position=position, text=text) for position, text in enumerate(row.steps)]
        tags: dict[str, RecipeTag] = {}
        for tag in row.tags:
            text = clean(tag)[:40]
            if text:
                tags.setdefault(name_key(text), RecipeTag(group_id=gid, name=text, name_key=name_key(text)))
        recipe.tags = list(tags.values())
        db.add(recipe)
        ids.put("recipe", row.id, recipe, where)
    db.flush()
    for file_id, recipe in ids.maps.get("recipe", {}).items():
        recipes[file_id] = recipe.id

    for index, row in enumerate(data.products):
        if row.leftover_recipe_id is not None:
            recipe = ids.get("recipe", row.leftover_recipe_id, f"products[{index}].leftover_recipe_id")
            product = product_of(row, index, leftover_key(recipe.id))
            product.leftover_recipe_id = recipe.id
    db.flush()
    for index, row in enumerate(data.products):
        product = ids.get("product", row.id, f"products[{index}]")
        for number, own in enumerate(row.units):
            unit = ids.get("unit", own.unit_id, f"products[{index}].units[{number}]", False)
            db.add(ProductUnit(group_id=gid, product_id=product.id, unit_id=unit.id, amount=own.amount))
        if row.food_groups_set:
            product.food_groups_set = True
            for group_key in dict.fromkeys(row.food_groups):
                if group_key in food_groups.BY_KEY:
                    db.add(ProductFoodGroup(group_id=gid, product_id=product.id, food_group=group_key))
    codes: set[str] = set()
    for index, row in enumerate(data.product_codes):
        if row.code in codes:
            raise invalid(f"product_codes[{index}].code", "A barcode appears twice")
        codes.add(row.code)
        unit = ids.get("unit", row.unit.id if row.unit else None, f"product_codes[{index}].unit")
        db.add(
            ProductCode(
                group_id=gid,
                code=row.code,
                product_id=ids.get("product", row.product_id, f"product_codes[{index}]", False).id,
                amount=row.amount,
                unit_id=unit.id if unit else None,
            )
        )

    for index, row in enumerate(data.cook_log):
        recipe = ids.get("recipe", row.recipe_id, f"cook_log[{index}].recipe_id", False)
        db.add(
            CookLog(
                group_id=gid,
                recipe_id=recipe.id,
                user_id=user.id,
                cooked_on=row.cooked_on,
                servings=row.servings,
                note=clean(row.note) if row.note else None,
            )
        )

    entries: dict[int, StockEntry] = {}
    for index, row in enumerate(data.stock):
        entry = StockEntry(
            group_id=gid,
            product_id=ids.get("product", row.product_id, f"stock[{index}].product_id", False).id,
            location_id=getattr(ids.get("location", row.location_id, f"stock[{index}].location_id"), "id", None),
            amount=row.amount,
            bought_amount=row.bought_amount,
            best_before=row.best_before,
            opened_on=row.opened_on,
            frozen_on=row.frozen_on,
            created_at=_naive(row.created_at) or now,
        )
        db.add(entry)
        if row.id is not None:
            entries[row.id] = entry
    db.flush()

    # The journal in its batches: a batch is named after the ID of its first line
    batches: dict[int, int] = {}
    for index, row in enumerate(data.stock_log):
        where = f"stock_log[{index}]"
        # An entry that was used up is gone; its lines keep the history without it
        entry = entries.get(row.entry_id) if row.entry_id is not None else None
        line = StockLog(
            group_id=gid,
            batch=batches.get(row.batch, 0),
            kind=row.kind,
            product_id=ids.get("product", row.product_id, f"{where}.product_id", False).id,
            entry_id=entry.id if entry else None,
            change=row.change,
            presence=row.presence,
            location_id=getattr(ids.get("location", row.location_id, f"{where}.location_id"), "id", None),
            best_before=row.best_before,
            opened_on=row.opened_on,
            frozen_on=row.frozen_on,
            bought_amount=row.bought_amount,
            price_cents=row.price_cents,
            recipe_id=getattr(ids.get("recipe", row.recipe_id, f"{where}.recipe_id"), "id", None),
            user_id=user.id,
            created_at=_naive(row.created_at) or now,
            undone_at=_naive(row.undone_at),
            undone_by=user.id if row.undone_at else None,
        )
        db.add(line)
        if row.batch not in batches:
            db.flush()
            batches[row.batch] = line.batch = line.id

    for index, row in enumerate(data.shopping_list):
        where = f"shopping_list[{index}]"
        unit = ids.get("unit", row.unit.id if row.unit else None, f"{where}.unit")
        recipe = ids.get("recipe", row.recipe.id if row.recipe else None, f"{where}.recipe")
        db.add(
            ShoppingItem(
                group_id=gid,
                product_id=ids.get("product", row.product.id, f"{where}.product", False).id,
                amount=row.amount,
                unit_id=unit.id if unit else None,
                note=row.note,
                recipe_id=recipe.id if recipe else None,
                checked=row.checked,
                checked_at=now if row.checked else None,
                checked_by=user.id if row.checked else None,
                stocked_at=now if row.stocked else None,
                created_by=user.id,
            )
        )

    for index, row in enumerate(data.stores):
        store = Store(group_id=gid, name=clean(row.name), position=row.position)
        db.add(store)
        db.flush()
        seen: set[int] = set()
        for number, placed in enumerate(row.aisles):
            aisle = ids.get("aisle", placed.aisle_id, f"stores[{index}].aisles[{number}].aisle_id", False)
            if aisle.id in seen:
                raise invalid(f"stores[{index}].aisles[{number}].aisle_id", "An aisle appears twice in a store")
            seen.add(aisle.id)
            db.add(
                StoreAisle(group_id=gid, store_id=store.id, aisle_id=aisle.id, position=number, hidden=placed.hidden)
            )

    regular: set[int] = set()
    for index, row in enumerate(data.staples):
        where = f"staples[{index}]"
        product = ids.get("product", row.product_id, f"{where}.product_id", False)
        if product.id in regular:
            raise invalid(f"{where}.product_id", "A product is bought regularly twice")
        regular.add(product.id)
        unit = ids.get("unit", row.unit_id, f"{where}.unit_id")
        db.add(
            Staple(
                group_id=gid,
                product_id=product.id,
                amount=row.amount,
                unit_id=unit.id if unit else None,
                note=row.note,
                every_days=row.every_days,
                next_on=row.next_on,
                paused=row.paused,
                created_by=user.id,
            )
        )

    planned: dict[int, PlanEntry] = {}
    links: list[tuple[PlanEntry, int]] = []
    for index, row in enumerate(data.meal_plan):
        where = f"meal_plan[{index}]"
        recipe = ids.get("recipe", row.recipe_id, f"{where}.recipe_id")
        product = ids.get("product", row.product_id, f"{where}.product_id")
        slot = ids.get("slot", row.slot_id, f"{where}.slot_id")
        unit = ids.get("unit", row.unit_id, f"{where}.unit_id")
        entry = PlanEntry(
            group_id=gid,
            day=row.day,
            slot_id=slot.id if slot else None,
            position=row.position,
            kind=row.kind,
            recipe_id=recipe.id if recipe else None,
            title=row.title,
            product_id=product.id if product else None,
            amount=row.amount,
            unit_id=unit.id if unit else None,
            servings=row.servings,
            note=row.note,
            done_at=_naive(row.done_at),
            shopped_at=_naive(row.shopped_at),
            freeze=row.freeze,
            created_by=user.id,
        )
        db.add(entry)
        if row.id is not None:
            planned[row.id] = entry
        if row.prep_entry_id is not None:
            links.append((entry, row.prep_entry_id))
    db.flush()
    for entry, file_id in links:
        entry.prep_entry_id = planned[file_id].id

    # People without a login, with what they avoid
    for row in data.eaters:
        if row.member:
            continue
        eater = Eater(group_id=gid, name=clean(row.name)[:60] or "?", position=taste_service._next_position(db, gid))
        db.add(eater)
        db.flush()
        seen_targets: set[tuple] = set()
        for item in row.dislikes:
            product = ids.get("product", item.product_id, "eaters.dislikes.product_id")
            group_key = item.food_group if item.food_group in food_groups.BY_KEY else None
            target = (product.id if product else None, group_key)
            if (target[0] is None) == (target[1] is None) or target in seen_targets:
                continue
            seen_targets.add(target)
            db.add(
                Dislike(group_id=gid, eater_id=eater.id, product_id=target[0], food_group=target[1], level=item.level)
            )
    # Kept even for a site this instance does not read: it is hidden if the operator adds it later
    for key in sorted(set(data.web_sources_hidden)):
        db.add(WebSourceHidden(group_id=gid, source=key))
    db.flush()
    # The products whose own photo waits in photos.zip
    pictured = {row.id: ids.get("product", row.id, "products").id for row in data.products if row.photo}
    return group, recipes, pictured
