"""Units, aisles and products of a household: what recipes, the shopping list and the pantry share."""

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models.group import Group
from app.models.plan import MealSlot, PlanEntry
from app.models.product import KIND_COUNT, Aisle, Location, Product, ProductCode, ProductUnit, Unit
from app.models.recipe import Ingredient
from app.models.shopping import ShoppingItem, Staple
from app.services import nutrition_service, product_picture, taste_service, unit_catalog, word_forms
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
        MealSlot(group_id=group.id, name=name, kind=kind, position=position)
        for position, (name, kind) in enumerate(unit_catalog.MEAL_SLOTS[language])
    )


def relabel(db: Session, group: Group, old: str, new: str) -> dict[str, int]:
    """A household changes its language: what still carries the app's name in ``old`` gets the name
    in ``new``; what the household named itself stays. Returns how many of each were renamed (the caller commits)."""
    if old not in unit_catalog.LANGUAGES:
        old = "en"
    renamed = {"units": 0, "aisles": 0, "locations": 0, "meals": 0, "leftovers": 0}
    if old == new:
        return renamed
    units = list(db.scalars(select(Unit).where(Unit.group_id == group.id)))
    taken = {unit.name_key for unit in units}
    for unit in units:
        entry = unit_catalog.BY_KEY.get(unit.key or "")
        if entry is None or (unit.name, unit.plural) != entry.name(old):
            continue
        name, plural = entry.name(new)
        key = unit_key(name)
        if (name, plural) == (unit.name, unit.plural) or (key != unit.name_key and key in taken):
            continue  # Same in both languages, or the household has an own unit of that name
        taken.discard(unit.name_key)
        unit.name, unit.plural, unit.name_key = name, plural, key
        taken.add(key)
        renamed["units"] += 1

    def names(table: dict, language: str) -> list[str]:
        return [item if isinstance(item, str) else item[0] for item in table[language]]

    pairs = (
        (Aisle, "aisles", names(unit_catalog.AISLES, old), names(unit_catalog.AISLES, new)),
        (Location, "locations", names(unit_catalog.LOCATIONS, old), names(unit_catalog.LOCATIONS, new)),
        (MealSlot, "meals", names(unit_catalog.MEAL_SLOTS, old), names(unit_catalog.MEAL_SLOTS, new)),
    )
    for model, label, before, after in pairs:
        names = dict(zip(before, after, strict=True))
        for row in db.scalars(select(model).where(model.group_id == group.id)):
            if row.name in names and names[row.name] != row.name:
                row.name = names[row.name]
                renamed[label] += 1
    before, after = (unit_catalog.LEFTOVERS[language].split("{title}")[0] for language in (old, new))
    leftovers = select(Product).where(Product.group_id == group.id, Product.leftover_recipe_id.is_not(None))
    for product in db.scalars(leftovers):
        if product.name.startswith(before):
            product.name = (after + product.name[len(before) :])[:120]
            renamed["leftovers"] += 1
    return renamed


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
        # Read on first need: name_key -> id of the household's products, and every name that could
        # be the plural of one -> the name_key it would be the plural of (word_forms)
        self._keys: dict[str, int] | None = None
        self._plural_of: dict[str, str] = {}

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

    def _other_form(self, key: str) -> tuple[Product, bool] | None:
        """The household's product that the name ``key`` is the plural (True) or the singular
        (False) of: "Äpfel" finds "Apfel"."""
        for known, product in self._products.items():
            if word_forms.same(key, known):
                return product, word_forms.is_plural_of(key, known)
        if self._keys is None:
            rows = self.ctx.db.execute(
                select(Product.name_key, Product.id).where(
                    Product.group_id == self.ctx.group.id, Product.leftover_recipe_id.is_(None)
                )
            )
            self._keys = {known: product_id for known, product_id in rows}
            for known in sorted(self._keys):
                for plural in word_forms.plural_keys(known):
                    self._plural_of.setdefault(plural, known)
        if (singular := self._plural_of.get(key)) is not None:
            return self.ctx.db.get(Product, self._keys[singular]), True
        for plural in sorted(word_forms.plural_keys(key)):
            if plural in self._keys:
                return self.ctx.db.get(Product, self._keys[plural]), False
        return None

    def _find(self, name: str) -> tuple[Product, bool | None] | None:
        """The product a name means, and whether the name is its plural (True), its singular (False)
        or how the product itself is written (None)."""
        key = name_key(name)
        if key in self._products:
            return self._products[key], None
        found = self.ctx.db.scalar(
            select(Product).where(Product.group_id == self.ctx.group.id, Product.name_key == key)
        )
        if found is not None:
            self._products[key] = found
            return found, None
        return self._other_form(key)

    def existing_product(self, name: str) -> Product | None:
        """The product of that name, also written in the other number ("Äpfel" for "Apfel"); changes nothing."""
        found = self._find(name)
        return found[0] if found is not None else None

    def product(self, name: str) -> Product:
        """The product of that name; a new name is a new product. A name that is the plural or the
        singular of a product means that product, which remembers both forms from then on."""
        found = self._find(name)
        if found is None:
            product = Product(group_id=self.ctx.group.id, name=clean(name), name_key=name_key(name))
            self.ctx.db.add(product)
            self._products[product.name_key] = product
            return product
        product, is_plural = found
        if is_plural is not None and product.singular is None and product.plural is None:
            written = clean(name)
            product.singular, product.plural = (product.name, written) if is_plural else (written, product.name)
        return product


def product_ref(product: Product) -> dict:
    """A product where a line shows it with an amount: its name and, when known, both of its forms."""
    return {"id": product.id, "name": product.name, "singular": product.singular, "plural": product.plural}


def unit_read(unit: Unit | None) -> dict | None:
    if unit is None:
        return None
    return {"id": unit.id, "name": unit.name, "plural": unit.plural, "kind": unit.kind, "factor": unit.factor}


def list_units(ctx: GroupContext) -> list[dict]:
    units = ctx.db.scalars(select(Unit).where(Unit.group_id == ctx.group.id).order_by(Unit.kind, Unit.name_key))
    recipes, uses = _unit_uses(ctx)
    return [_unit_admin(unit, recipes, uses) for unit in units]


def _unit_admin(unit: Unit, recipes: dict[int, int], uses: dict[int, int]) -> dict:
    return unit_read(unit) | {
        "catalog": unit.key is not None,
        "recipes": recipes.get(unit.id, 0),
        "uses": uses.get(unit.id, 0),
    }


def _unit_uses(ctx: GroupContext, unit_id: int | None = None) -> tuple[dict[int, int], dict[int, int]]:
    """Unit id -> recipes that use it, and -> everything that uses it (lines, list, products, codes)."""
    group = ctx.group.id

    def counted(column, model, distinct=None) -> dict[int, int]:
        query = select(column, func.count(func.distinct(distinct)) if distinct is not None else func.count())
        query = query.where(model.group_id == group, column.is_not(None))
        if unit_id is not None:
            query = query.where(column == unit_id)
        return dict(ctx.db.execute(query.group_by(column)).all())

    recipes = counted(Ingredient.unit_id, Ingredient, Ingredient.recipe_id)
    uses: dict[int, int] = {}
    for found in (
        counted(Ingredient.unit_id, Ingredient),
        counted(ShoppingItem.unit_id, ShoppingItem),
        counted(Staple.unit_id, Staple),
        counted(Product.stock_unit_id, Product),
        counted(ProductUnit.unit_id, ProductUnit),
        counted(ProductCode.unit_id, ProductCode),
    ):
        for key, count in found.items():
            uses[key] = uses.get(key, 0) + count
    return recipes, uses


def get_unit(ctx: GroupContext, unit_id: int) -> Unit:
    unit = ctx.db.scalar(select(Unit).where(Unit.id == unit_id, Unit.group_id == ctx.group.id))
    if unit is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "unit_not_found", "Unit not found")
    return unit


def _unit_name_free(ctx: GroupContext, unit: Unit | None, name: str, plural: str | None) -> None:
    """A line is read by the name and the plural of every unit: neither may be another unit's."""
    taken: dict[str, Unit] = {}
    for other in ctx.db.scalars(select(Unit).where(Unit.group_id == ctx.group.id)):
        if unit is not None and other.id == unit.id:
            continue
        taken[other.name_key] = other
        if other.plural:
            taken.setdefault(unit_key(other.plural), other)
    for written in (name, plural):
        if written and (other := taken.get(unit_key(written))) is not None:
            raise AppError(
                status.HTTP_409_CONFLICT,
                "unit_exists",
                "Another unit is written that way",
                other_id=other.id,
                name=other.name,
            )


def create_unit(ctx: GroupContext, fields: dict) -> dict:
    """An own unit: a counting one (glass, tray) or one with a fixed size in grams or millilitres."""
    name, plural = clean(fields["name"]), fields.get("plural")
    plural = clean(plural) or None if plural else None
    _unit_name_free(ctx, None, name, plural)
    kind, factor = fields["kind"], fields.get("factor")
    if (kind == KIND_COUNT) != (factor is None):
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "unit_factor",
            "A unit of mass or volume needs its size; a counting unit has none",
        )
    unit = Unit(
        group_id=ctx.group.id, name=name, plural=plural, name_key=unit_key(name), key=None, kind=kind, factor=factor
    )
    ctx.db.add(unit)
    ctx.db.flush()
    record(ctx, "unit", unit.id, "create", {"name": unit.name})
    ctx.db.commit()
    return _unit_admin(unit, {}, {})


def update_unit(ctx: GroupContext, unit_id: int, fields: dict) -> dict:
    """Name and plural; what the unit is (its kind and size) stays, because amounts are written in it."""
    unit = get_unit(ctx, unit_id)
    name = clean(fields["name"]) if fields.get("name") else unit.name
    plural = fields["plural"] if "plural" in fields else unit.plural
    plural = clean(plural) or None if plural else None
    _unit_name_free(ctx, unit, name, plural)
    before = unit.name
    unit.name, unit.name_key, unit.plural = name, unit_key(name), plural
    if before != unit.name:
        record(ctx, "unit", unit.id, "update", {"from": before, "into": unit.name})
    ctx.db.commit()
    recipes, uses = _unit_uses(ctx, unit.id)
    return _unit_admin(unit, recipes, uses)


def delete_unit(ctx: GroupContext, unit_id: int) -> None:
    unit = get_unit(ctx, unit_id)
    recipes, uses = _unit_uses(ctx, unit.id)
    if uses.get(unit.id):
        raise AppError(
            status.HTTP_409_CONFLICT,
            "unit_in_use",
            "Recipes, the shopping list or products still use the unit; merge it into another instead",
            recipes=recipes.get(unit.id, 0),
            uses=uses[unit.id],
        )
    record(ctx, "unit", unit.id, "delete", {"name": unit.name})
    ctx.db.delete(unit)
    ctx.db.commit()


def merge_unit(ctx: GroupContext, unit_id: int, into_id: int) -> dict:
    """ "Stk" and "Stück" are the same: everything written in ``unit`` is written in ``into`` afterwards.

    Only counting units: units of mass or volume convert into each other anyway, and merging
    "kg" into "g" would change every amount written in it."""
    unit, into = get_unit(ctx, unit_id), get_unit(ctx, into_id)
    if unit.id == into.id:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "merge_same", "A unit cannot be merged into itself")
    if unit.kind != KIND_COUNT or into.kind != KIND_COUNT:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "unit_merge_kind",
            "Only counting units can be merged; units of mass and volume convert by themselves",
        )
    for model in (Ingredient, ShoppingItem, Staple, ProductCode):
        ctx.db.execute(update(model).where(model.unit_id == unit.id).values(unit_id=into.id))
    ctx.db.execute(update(Product).where(Product.stock_unit_id == unit.id).values(stock_unit_id=into.id))
    from app.services import units as conversions

    for own in list(ctx.db.scalars(select(ProductUnit).where(ProductUnit.unit_id == unit.id))):
        product = ctx.db.get(Product, own.product_id)
        known = any(other.unit_id == into.id for other in product.units if other is not own)
        if known or conversions.same(into, product.stock_unit):
            # The product says already what ``into`` is, or counts in it: that one stays
            product.units.remove(own)
        else:
            own.unit = into
        product.stock_version += 1
    # The catalogue's unit lives on in the one it was merged into: lines that write it find that one
    if into.key is None and unit.key is not None:
        into.key = unit.key
    record(ctx, "unit", into.id, "merge", {"from": unit.name, "into": into.name})
    ctx.db.flush()
    ctx.db.delete(unit)
    ctx.db.commit()
    recipes, uses = _unit_uses(ctx, into.id)
    return _unit_admin(into, recipes, uses)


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
    from app.services import store_service

    store_service.forget_aisle(ctx, aisle)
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


def _typed_product(ctx: GroupContext, product_id: int) -> Product:
    """A product someone named; leftovers belong to their recipe and are not renamed, merged or deleted."""
    product = get_product(ctx, product_id)
    if product.leftover_recipe_id is not None:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "product_leftovers",
            "Leftovers belong to their recipe; they are named and removed with it",
        )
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
        "singular": product.singular,
        "plural": product.plural,
        "aisle_id": product.aisle_id,
        "recipes": recipes,
        "tracked": product.tracked,
        "presence_only": product.presence_only,
        "stock_unit": unit_read(product.stock_unit),
        "min_amount": product.min_amount,
        "location_id": product.location_id,
        "shelf_days": product.shelf_days,
        "food_groups_set": product.food_groups_set,
        # What the household chose as its food (nutrition_service); not set: from the name
        "nutrition_code": product.nutrition_code,
        "nutrition_set": product.nutrition_set,
        # The last price: price_cents for price_amount of the stock unit
        "price_cents": product.price_cents,
        "price_amount": product.price_amount,
        # Its picture: an emoji the household chose, and whether it has a photo of its own
        # (photos.zip: product-<id>.jpg)
        "emoji": product.emoji,
        "photo": product.photo is not None,
        "times_bought": product.times_bought,
    }


def _product_full(ctx: GroupContext, product: Product) -> dict:
    groups = taste_service.groups_of(ctx, [product])[product.id]
    nutrition = nutrition_service.product_fields(product, ctx.group.language)
    return product_read(product, _uses(ctx).get(product.id, 0)) | {
        "food_groups": groups,
        "nutrition": nutrition,
        "picture": product_picture.read(product),
    }


def list_products(ctx: GroupContext) -> list[dict]:
    uses = _uses(ctx)
    products = list(
        ctx.db.scalars(
            select(Product)
            .where(Product.group_id == ctx.group.id, Product.leftover_recipe_id.is_(None))
            .order_by(Product.name_key)
        )
    )
    groups = taste_service.groups_of(ctx, products)
    # "Apfel" and "Äpfel" as two products (from before the two were told to be one): each names the other
    by_key = {product.name_key: product.id for product in products}
    twin: dict[int, int] = {}
    for product in products:
        for plural in sorted(word_forms.plural_keys(product.name_key)):
            if plural in by_key:
                twin.setdefault(product.id, by_key[plural])
                twin.setdefault(by_key[plural], product.id)
    return [
        product_read(product, uses.get(product.id, 0))
        | {
            "food_groups": groups[product.id],
            "same_as": twin.get(product.id),
            "nutrition": nutrition_service.product_fields(product, ctx.group.language),
            "picture": product_picture.read(product),
        }
        for product in products
    ]


def update_product(ctx: GroupContext, product_id: int, fields: dict) -> dict:
    product = get_product(ctx, product_id)
    if "name" in fields:
        _typed_product(ctx, product_id)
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
        if key != product.name_key:
            # Another name: what was known of its singular and plural no longer holds
            product.singular = product.plural = None
        product.name, product.name_key = clean(fields["name"]), key
    if "aisle_id" in fields:
        product.aisle_id = None if fields["aisle_id"] is None else get_aisle(ctx, fields["aisle_id"]).id
    _pantry_settings(ctx, product, fields)
    ctx.db.commit()
    return _product_full(ctx, product)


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
    product, into = _typed_product(ctx, product_id), _typed_product(ctx, into_id)
    if product.id == into.id:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "merge_same", "A product cannot be merged into itself")
    from app.services import barcode_service, staple_service, stock_service

    stock_service.merge_into(ctx, product, into)
    barcode_service.move_codes(ctx, product, into)
    staple_service.move_product(ctx, product.id, into.id)
    taste_service.merge_groups(ctx, product, into)
    product_picture.hand_over(ctx, product, into)
    for model in (Ingredient, ShoppingItem, PlanEntry):
        ctx.db.execute(update(model).where(model.product_id == product.id).values(product_id=into.id))
    into.times_bought += product.times_bought
    if into.aisle_id is None:
        into.aisle_id = product.aisle_id
    if into.singular is None and into.plural is None and word_forms.same(product.name_key, into.name_key):
        # "Apfel" merged into "Äpfel": the product keeps both forms for its lines
        forms = (into.name, product.name) if word_forms.is_plural_of(product.name_key, into.name_key) else None
        into.singular, into.plural = forms or (product.name, into.name)
    record(ctx, "product", into.id, "merge", {"from": product.name, "into": into.name})
    ctx.db.delete(product)
    ctx.db.commit()
    return _product_full(ctx, into)


def delete_product(ctx: GroupContext, product_id: int) -> None:
    product = _typed_product(ctx, product_id)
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
    from app.services import staple_service

    staple_service.forget_product(ctx, product.id)
    product_picture.forget_photo(ctx, product)
    ctx.db.flush()
    ctx.db.delete(product)
    ctx.db.commit()
