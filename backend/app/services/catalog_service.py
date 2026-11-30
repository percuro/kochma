"""Units, aisles and products of a household: what recipes, the shopping list and the pantry share."""

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models.group import Group
from app.models.plan import MealSlot
from app.models.product import Aisle, Location, Product, Unit
from app.models.recipe import Ingredient
from app.models.shopping import ShoppingItem
from app.services import unit_catalog
from app.services.access import GroupContext
from app.services.audit_service import record
from app.services.ingredient_parser import ParsedLine, clean, name_key, parse_line, unit_key
from app.services.unit_catalog import BY_ALIAS, CatalogUnit


def _new_unit(group_id: int, entry: CatalogUnit, language: str) -> Unit:
    name, plural = entry.name(language)
    return Unit(
        group_id=group_id,
        name=name,
        plural=plural,
        name_key=unit_key(name),
        key=entry.key,
        kind=entry.kind,
        factor=entry.factor,
    )


def seed(db: Session, group: Group) -> None:
    """What a new household starts with: the common units, the departments of a shop and the places
    things are kept (the caller commits)."""
    language = group.language if group.language in unit_catalog.LANGUAGES else "en"
    db.add_all(_new_unit(group.id, entry, language) for entry in unit_catalog.CATALOG if entry.seeded)
    db.add_all(
        Aisle(group_id=group.id, name=name, position=position)
        for position, name in enumerate(unit_catalog.AISLES[language])
    )
    db.add_all(
        Location(group_id=group.id, name=name, position=position, frozen=frozen)
        for position, (name, frozen) in enumerate(unit_catalog.LOCATIONS[language])
    )
    db.add_all(
        MealSlot(group_id=group.id, name=name, position=position)
        for position, name in enumerate(unit_catalog.MEAL_SLOTS[language])
    )


class Kitchen:
    """Units and products of one household while lines are read: finds them by how they are
    written and adds what is new. One instance per request; the caller commits."""

    def __init__(self, ctx: GroupContext):
        self.ctx = ctx
        self._units = list(ctx.db.scalars(select(Unit).where(Unit.group_id == ctx.group.id)))
        self._by_name: dict[str, Unit] = {}
        for unit in self._units:
            self._index(unit)
        self._products: dict[str, Product] = {}

    def _index(self, unit: Unit) -> None:
        self._by_name[unit.name_key] = unit
        if unit.plural:
            self._by_name.setdefault(unit_key(unit.plural), unit)

    def knows_unit(self, key: str) -> bool:
        return key in self._by_name or key in BY_ALIAS

    def unit(self, key: str | None) -> Unit | None:
        """The household's unit for how a line writes it; one of the catalogue is added on first use."""
        if key is None:
            return None
        if key in self._by_name:
            return self._by_name[key]
        entry = BY_ALIAS[key]
        for unit in self._units:
            if unit.key == entry.key:
                return unit
        unit = _new_unit(self.ctx.group.id, entry, self.ctx.group.language)
        if unit.name_key in self._by_name:
            # The household has an own unit of that name: the line means that one
            return self._by_name[unit.name_key]
        self.ctx.db.add(unit)
        self._units.append(unit)
        self._index(unit)
        return unit

    def unit_label(self, key: str | None) -> str | None:
        """How the unit of a line will be shown, without adding it."""
        if key is None:
            return None
        if key in self._by_name:
            return self._by_name[key].name
        entry = BY_ALIAS[key]
        own = next((unit.name for unit in self._units if unit.key == entry.key), None)
        return own or entry.name(self.ctx.group.language)[0]

    def parse(self, text: str) -> ParsedLine:
        return parse_line(text, self.knows_unit)

    def existing_product(self, name: str) -> Product | None:
        key = name_key(name)
        if key not in self._products:
            found = self.ctx.db.scalar(
                select(Product).where(Product.group_id == self.ctx.group.id, Product.name_key == key)
            )
            if found is None:
                return None
            self._products[key] = found
        return self._products[key]

    def product(self, name: str) -> Product:
        """The product of that name; a new name is a new product."""
        product = self.existing_product(name)
        if product is None:
            product = Product(group_id=self.ctx.group.id, name=clean(name), name_key=name_key(name))
            self.ctx.db.add(product)
            self._products[product.name_key] = product
        return product


def unit_read(unit: Unit | None) -> dict | None:
    if unit is None:
        return None
    return {"id": unit.id, "name": unit.name, "plural": unit.plural, "kind": unit.kind, "factor": unit.factor}


def list_units(ctx: GroupContext) -> list[dict]:
    units = ctx.db.scalars(select(Unit).where(Unit.group_id == ctx.group.id).order_by(Unit.kind, Unit.name_key))
    return [unit_read(unit) for unit in units]


# ---------- Aisles ----------


def list_aisles(ctx: GroupContext) -> list[Aisle]:
    return list(ctx.db.scalars(select(Aisle).where(Aisle.group_id == ctx.group.id).order_by(Aisle.position, Aisle.id)))


def get_aisle(ctx: GroupContext, aisle_id: int) -> Aisle:
    aisle = ctx.db.scalar(select(Aisle).where(Aisle.id == aisle_id, Aisle.group_id == ctx.group.id))
    if aisle is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "aisle_not_found", "Aisle not found")
    return aisle


def create_aisle(ctx: GroupContext, name: str) -> Aisle:
    last = ctx.db.scalar(select(func.max(Aisle.position)).where(Aisle.group_id == ctx.group.id))
    aisle = Aisle(group_id=ctx.group.id, name=clean(name), position=(last if last is not None else -1) + 1)
    ctx.db.add(aisle)
    ctx.db.commit()
    return aisle


def rename_aisle(ctx: GroupContext, aisle_id: int, name: str) -> Aisle:
    aisle = get_aisle(ctx, aisle_id)
    aisle.name = clean(name)
    ctx.db.commit()
    return aisle


def delete_aisle(ctx: GroupContext, aisle_id: int) -> None:
    """Its products are left without a department (they sort last on the list)."""
    aisle = get_aisle(ctx, aisle_id)
    ctx.db.execute(update(Product).where(Product.aisle_id == aisle.id).values(aisle_id=None))
    ctx.db.delete(aisle)
    ctx.db.commit()


def order_aisles(ctx: GroupContext, ids: list[int]) -> list[Aisle]:
    """The order of the shop: the ids in the order the departments are walked through."""
    aisles = {aisle.id: aisle for aisle in list_aisles(ctx)}
    if sorted(ids) != sorted(aisles):
        raise AppError(
            status.HTTP_409_CONFLICT, "aisles_changed", "The aisles have changed in the meantime; load them again"
        )
    for position, aisle_id in enumerate(ids):
        aisles[aisle_id].position = position
    ctx.db.commit()
    return list_aisles(ctx)


# ---------- Products ----------


def get_product(ctx: GroupContext, product_id: int) -> Product:
    product = ctx.db.scalar(select(Product).where(Product.id == product_id, Product.group_id == ctx.group.id))
    if product is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "product_not_found", "Product not found")
    return product


def _uses(ctx: GroupContext) -> dict[int, int]:
    """Product id -> number of recipes that use it."""
    rows = ctx.db.execute(
        select(Ingredient.product_id, func.count(func.distinct(Ingredient.recipe_id)))
        .where(Ingredient.group_id == ctx.group.id)
        .group_by(Ingredient.product_id)
    )
    return dict(rows.all())


def product_read(product: Product, recipes: int = 0) -> dict:
    return {
        "id": product.id,
        "name": product.name,
        "aisle_id": product.aisle_id,
        "recipes": recipes,
        "tracked": product.tracked,
        "presence_only": product.presence_only,
        "stock_unit": unit_read(product.stock_unit),
        "min_amount": product.min_amount,
        "location_id": product.location_id,
        "shelf_days": product.shelf_days,
    }


def list_products(ctx: GroupContext) -> list[dict]:
    uses = _uses(ctx)
    products = ctx.db.scalars(
        select(Product)
        .where(Product.group_id == ctx.group.id, Product.leftover_recipe_id.is_(None))
        .order_by(Product.name_key)
    )
    return [product_read(product, uses.get(product.id, 0)) for product in products]


def update_product(ctx: GroupContext, product_id: int, fields: dict) -> dict:
    product = get_product(ctx, product_id)
    if "name" in fields:
        key = name_key(fields["name"])
        other = ctx.db.scalar(
            select(Product).where(Product.group_id == ctx.group.id, Product.name_key == key, Product.id != product.id)
        )
        if other is not None:
            raise AppError(
                status.HTTP_409_CONFLICT,
                "product_exists",
                "There is another product of that name; merge the two instead",
                other_id=other.id,
                name=other.name,
            )
        product.name, product.name_key = clean(fields["name"]), key
    if "aisle_id" in fields:
        product.aisle_id = None if fields["aisle_id"] is None else get_aisle(ctx, fields["aisle_id"]).id
    _pantry_settings(ctx, product, fields)
    ctx.db.commit()
    return product_read(product, _uses(ctx).get(product.id, 0))


def _pantry_settings(ctx: GroupContext, product: Product, fields: dict) -> None:
    """How the pantry keeps the product: counted or not, in which unit, how much at least, where, how long."""
    from app.services import stock_service

    if "tracked" in fields:
        product.tracked = fields["tracked"]
    if "presence_only" in fields and fields["presence_only"] is not None:
        if fields["presence_only"] != product.presence_only and stock_service.has_stock(ctx, product):
            raise AppError(
                status.HTTP_409_CONFLICT,
                "product_in_stock",
                "Use up or count the product first; then it can be kept the other way",
            )
        product.presence_only = fields["presence_only"]
    if "stock_unit_id" in fields:
        stock_service.change_stock_unit(ctx, product, fields["stock_unit_id"])
    if "min_amount" in fields:
        product.min_amount = fields["min_amount"]
    if "location_id" in fields:
        location_id = fields["location_id"]
        product.location_id = None if location_id is None else stock_service.get_location(ctx, location_id).id
    if "shelf_days" in fields:
        product.shelf_days = fields["shelf_days"]
    if {"min_amount", "presence_only", "stock_unit_id"} & fields.keys():
        product.stock_version += 1
        ctx.db.flush()
        stock_service._refill(ctx, product)


def merge_product(ctx: GroupContext, product_id: int, into_id: int) -> dict:
    """ "Zwiebel" and "Zwiebeln" are the same thing: recipes and the list use ``into`` afterwards."""
    product, into = get_product(ctx, product_id), get_product(ctx, into_id)
    if product.id == into.id:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "merge_same", "A product cannot be merged into itself")
    from app.services import barcode_service, stock_service

    stock_service.merge_into(ctx, product, into)
    barcode_service.move_codes(ctx, product, into)
    for model in (Ingredient, ShoppingItem):
        ctx.db.execute(update(model).where(model.product_id == product.id).values(product_id=into.id))
    if into.aisle_id is None:
        into.aisle_id = product.aisle_id
    record(ctx, "product", into.id, "merge", {"from": product.name, "into": into.name})
    ctx.db.delete(product)
    ctx.db.commit()
    return product_read(into, _uses(ctx).get(into.id, 0))


def delete_product(ctx: GroupContext, product_id: int) -> None:
    product = get_product(ctx, product_id)
    used = ctx.db.scalar(select(func.count()).select_from(Ingredient).where(Ingredient.product_id == product.id))
    listed = ctx.db.scalar(select(func.count()).select_from(ShoppingItem).where(ShoppingItem.product_id == product.id))
    from app.services import barcode_service, stock_service

    stocked = stock_service.has_stock(ctx, product)
    if used or listed or stocked:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "product_in_use",
            "The product is used by recipes, is on the shopping list or in the pantry",
            recipes=used,
            items=listed,
            stock=stocked,
        )
    stock_service.forget(ctx, product)
    barcode_service.forget_codes(ctx, product)
    ctx.db.delete(product)
    ctx.db.commit()
