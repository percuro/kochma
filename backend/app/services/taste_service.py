"""Who eats with a household and what they avoid; which recipes that touches.

Members eat with their household from the day they join; people without a login (children) are
added by name. A dislike names a product or a food group (app.services.food_groups) and is
either "does not like it" or "must not eat it" (an allergy). It never hides or forbids
anything by itself: recipes say whom they do not suit, suggestions put them last, and planning
one that someone is allergic to asks first.
"""

from fastapi import status
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.errors import AppError
from app.models.group import Membership
from app.models.product import Product
from app.models.recipe import Ingredient
from app.models.taste import LEVEL_ALLERGY, LEVEL_DISLIKE, Dislike, Eater, ProductFoodGroup
from app.models.user import User
from app.services import food_groups
from app.services.access import GroupContext
from app.services.audit_service import record
from app.services.ingredient_parser import clean, name_key

# ---------- Eaters ----------


def add_member(db: Session, group_id: int, user_id: int) -> None:
    """A member eats with the household (the caller commits; once per member and household)."""
    exists = db.scalar(select(Eater.id).where(Eater.group_id == group_id, Eater.user_id == user_id))
    if exists is None:
        db.add(Eater(group_id=group_id, user_id=user_id, position=_next_position(db, group_id)))


def _next_position(db: Session, group_id: int) -> int:
    last = db.scalar(select(func.max(Eater.position)).where(Eater.group_id == group_id))
    return 0 if last is None else last + 1


def _active(ctx: GroupContext) -> list[tuple[Eater, str]]:
    """The household's eaters with their names: persons, and members while they are in it."""
    rows = ctx.db.execute(
        select(Eater, User.display_name, User.username, Membership.active)
        .outerjoin(User, User.id == Eater.user_id)
        .outerjoin(Membership, (Membership.user_id == Eater.user_id) & (Membership.group_id == Eater.group_id))
        .where(Eater.group_id == ctx.group.id)
        .order_by(Eater.position, Eater.id)
    )
    found = []
    for eater, display_name, username, active in rows:
        if eater.user_id is None:
            found.append((eater, eater.name or ""))
        elif active:
            found.append((eater, display_name or username or ""))
    return found


def get_eater(ctx: GroupContext, eater_id: int) -> Eater:
    eater = ctx.db.scalar(select(Eater).where(Eater.id == eater_id, Eater.group_id == ctx.group.id))
    if eater is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "eater_not_found", "This person does not eat with the household")
    return eater


def _dislike_read(row: Dislike, products: dict[int, str], language: str) -> dict:
    if row.food_group is not None:
        group = food_groups.BY_KEY.get(row.food_group)
        name = group.name(language) if group else row.food_group
    else:
        name = products.get(row.product_id, "")
    return {"product_id": row.product_id, "food_group": row.food_group, "name": name, "level": row.level}


def list_eaters(ctx: GroupContext) -> list[dict]:
    eaters = _active(ctx)
    product_ids = {row.product_id for eater, _ in eaters for row in eater.dislikes if row.product_id}
    products = _names(ctx, product_ids)
    return [
        {
            "id": eater.id,
            "name": name,
            "member": eater.user_id is not None,
            "me": eater.user_id == ctx.user.id,
            "dislikes": [_dislike_read(row, products, ctx.group.language) for row in eater.dislikes],
        }
        for eater, name in eaters
    ]


def _names(ctx: GroupContext, product_ids: set[int]) -> dict[int, str]:
    if not product_ids:
        return {}
    return dict(ctx.db.execute(select(Product.id, Product.name).where(Product.id.in_(product_ids))).all())


def _eater_read(ctx: GroupContext, eater_id: int) -> dict:
    return next(eater for eater in list_eaters(ctx) if eater["id"] == eater_id)


def create_person(ctx: GroupContext, name: str) -> dict:
    eater = Eater(group_id=ctx.group.id, name=clean(name)[:60], position=_next_position(ctx.db, ctx.group.id))
    ctx.db.add(eater)
    ctx.db.flush()
    record(ctx, "eater", eater.id, "create", {"name": eater.name})
    ctx.db.commit()
    return _eater_read(ctx, eater.id)


def rename_person(ctx: GroupContext, eater_id: int, name: str) -> dict:
    eater = _person(ctx, eater_id)
    eater.name = clean(name)[:60]
    ctx.db.commit()
    return _eater_read(ctx, eater.id)


def delete_person(ctx: GroupContext, eater_id: int) -> None:
    eater = _person(ctx, eater_id)
    record(ctx, "eater", eater.id, "delete", {"name": eater.name})
    ctx.db.delete(eater)
    ctx.db.commit()


def _person(ctx: GroupContext, eater_id: int) -> Eater:
    eater = get_eater(ctx, eater_id)
    if eater.user_id is not None:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "eater_member",
            "A member eats with the household while they are in it; their name is their account's",
        )
    return eater


def set_dislikes(ctx: GroupContext, eater_id: int, items: list[dict]) -> dict:
    """All of a person's dislikes at once: each a product or a food group, and how strongly."""
    eater = get_eater(ctx, eater_id)
    if eater.user_id is not None and not any(e.id == eater.id for e, _ in _active(ctx)):
        raise AppError(status.HTTP_404_NOT_FOUND, "eater_not_found", "This person does not eat with the household")
    from app.services.catalog_service import Kitchen, get_product

    kitchen = Kitchen(ctx)
    wanted: dict[tuple, str] = {}
    for item in items:
        product_id, group = item.get("product_id"), item.get("food_group")
        product_name = clean(item.get("product_name") or "") or None
        if sum(target is not None for target in (product_id, product_name, group)) != 1:
            raise AppError(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "dislike_target", "Name one product or one food group"
            )
        if group is not None and group not in food_groups.BY_KEY:
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "food_group_unknown", "No such food group")
        if product_name is not None:
            # Typed by hand: the household's product of that name, or a new one, as on the list
            product = kitchen.product(product_name)
            ctx.db.flush()
            product_id = product.id
        if product_id is not None:
            product = get_product(ctx, product_id)
            if product.leftover_recipe_id is not None:
                raise AppError(
                    status.HTTP_422_UNPROCESSABLE_CONTENT, "product_leftovers", "Leftovers are not something to avoid"
                )
        level = item.get("level") or LEVEL_DISLIKE
        key = (product_id, group)
        # Named twice: the stronger one counts
        if wanted.get(key) != LEVEL_ALLERGY:
            wanted[key] = level
    ctx.db.execute(delete(Dislike).where(Dislike.eater_id == eater.id))
    ctx.db.flush()
    for (product_id, group), level in wanted.items():
        ctx.db.add(
            Dislike(group_id=ctx.group.id, eater_id=eater.id, product_id=product_id, food_group=group, level=level)
        )
    record(ctx, "eater", eater.id, "update", {"dislikes": len(wanted)})
    ctx.db.commit()
    ctx.db.expire(eater)
    return _eater_read(ctx, eater.id)


# ---------- Food groups of products ----------


def groups_of(ctx: GroupContext, products) -> dict[int, list[str]]:
    """Product id -> its food groups: what the household said, else what its name suggests."""
    said = [product.id for product in products if product.food_groups_set]
    stored: dict[int, list[str]] = {product_id: [] for product_id in said}
    if said:
        rows = ctx.db.execute(
            select(ProductFoodGroup.product_id, ProductFoodGroup.food_group).where(
                ProductFoodGroup.product_id.in_(said)
            )
        )
        for product_id, group in rows:
            stored[product_id].append(group)
    order = [group.key for group in food_groups.CATALOG]
    result = {}
    for product in products:
        if product.food_groups_set:
            result[product.id] = sorted(stored[product.id], key=lambda key: order.index(key) if key in order else 99)
        else:
            result[product.id] = food_groups.suggest(product.name)
    return result


def set_product_groups(ctx: GroupContext, product: Product, groups: list[str]) -> list[str]:
    unknown = [group for group in groups if group not in food_groups.BY_KEY]
    if unknown:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "food_group_unknown", "No such food group", key=unknown[0]
        )
    ctx.db.execute(delete(ProductFoodGroup).where(ProductFoodGroup.product_id == product.id))
    for group in dict.fromkeys(groups):
        ctx.db.add(ProductFoodGroup(group_id=ctx.group.id, product_id=product.id, food_group=group))
    product.food_groups_set = True
    ctx.db.flush()
    return groups_of(ctx, [product])[product.id]


def reset_product_groups(ctx: GroupContext, product: Product) -> list[str]:
    """Back to what the name suggests."""
    ctx.db.execute(delete(ProductFoodGroup).where(ProductFoodGroup.product_id == product.id))
    product.food_groups_set = False
    ctx.db.flush()
    return food_groups.suggest(product.name)


def merge_groups(ctx: GroupContext, product: Product, into: Product) -> None:
    """Before ``product`` is merged into ``into``: dislikes of it are dislikes of ``into``."""
    for row in list(ctx.db.scalars(select(Dislike).where(Dislike.product_id == product.id))):
        twin = ctx.db.scalar(select(Dislike).where(Dislike.eater_id == row.eater_id, Dislike.product_id == into.id))
        if twin is None:
            row.product_id = into.id
        else:
            if row.level == LEVEL_ALLERGY:
                twin.level = LEVEL_ALLERGY
            ctx.db.delete(row)
    ctx.db.flush()


# ---------- Which recipes it touches ----------


def conflicts(ctx: GroupContext, recipe_ids: list[int] | None = None, items: bool = True) -> dict[int, list[dict]]:
    """Recipe id -> whom it does not suit: [{eater_id, name, level, items}], allergies first.

    A line is avoided when its product is avoided, one of its food groups is, or its name says it
    is an avoided product (``names_match``: "Öl zum Braten" avoided marks "Öl (zum Braten)").

    ``items`` names what in the recipe is avoided ("Champignons"); lists of recipes leave them out
    (``items=False``: whom it does not suit is enough there). Recipes that suit everyone are left out."""
    eaters = [(eater, name) for eater, name in _active(ctx) if eater.dislikes]
    if not eaters:
        return {}
    query = (
        select(Ingredient.recipe_id, Ingredient.product_id, Ingredient.note)
        .where(Ingredient.group_id == ctx.group.id)
        .distinct()
    )
    if recipe_ids is not None:
        if not recipe_ids:
            return {}
        query = query.where(Ingredient.recipe_id.in_(recipe_ids))
    lines = ctx.db.execute(query).all()
    product_ids = {product_id for _, product_id, _ in lines}
    # Plain rows: groups_of only reads id, name and food_groups_set
    products = (
        ctx.db.execute(
            select(Product.id, Product.name, Product.food_groups_set).where(Product.id.in_(product_ids))
        ).all()
        if product_ids
        else []
    )
    groups = groups_of(ctx, products)
    names = {product.id: product.name for product in products}

    avoiding = _avoiding(eaters)
    keys = _disliked_keys(ctx, avoiding)

    # (product id, note) -> [(eater id, name, level)] of everyone who avoids such a line
    avoided: dict[tuple[int, str | None], list[tuple[int, str, str]]] = {}
    for _, product_id, note in lines:
        if (product_id, note) in avoided:
            continue
        own = groups.get(product_id, ())
        line_name, line_note = name_key(names.get(product_id, "")), name_key(note or "")
        found = []
        for eater_id, name, by_product, by_group in avoiding:
            levels = [by_product[product_id]] if product_id in by_product else []
            levels += [
                level
                for disliked, level in by_product.items()
                if disliked != product_id and (key := keys.get(disliked)) and names_match(key, line_name, line_note)
            ]
            levels += [by_group[group] for group in own if group in by_group]
            if levels:
                found.append((eater_id, name, LEVEL_ALLERGY if LEVEL_ALLERGY in levels else LEVEL_DISLIKE))
        avoided[(product_id, note)] = found

    found: dict[int, dict[int, dict]] = {}
    for recipe_id, product_id, note in lines:
        for eater_id, name, level in avoided[(product_id, note)]:
            entry = found.setdefault(recipe_id, {}).setdefault(
                eater_id, {"eater_id": eater_id, "name": name, "level": level, "items": []}
            )
            if level == LEVEL_ALLERGY:
                entry["level"] = LEVEL_ALLERGY
            if items and names[product_id] not in entry["items"]:
                entry["items"].append(names[product_id])
    return {
        recipe_id: sorted(by_eater.values(), key=lambda e: (e["level"] != LEVEL_ALLERGY, e["name"].casefold()))
        for recipe_id, by_eater in found.items()
    }


def names_match(key: str, name: str, note: str = "") -> bool:
    """Whether a line is the disliked product ``key`` by its name (all three compared as name_key):
    the same name, its name as whole words of the line's ("Champignons" in "braune Champignons",
    "Öl" in "Öl zum Braten"), or the line's name and note together ("Öl" noted "zum Braten" for
    "Öl zum Braten"). Parts of compound words do not count: "Öl" is not "Olivenöl"."""
    if not key:
        return False
    if key == name or f" {key} " in f" {name} ":
        return True
    return bool(note) and key.startswith(f"{name} ") and f" {key} " in f" {name} {note} "


def _disliked_keys(ctx: GroupContext, avoiding) -> dict[int, str]:
    """Product id -> name_key of every product someone avoids."""
    product_ids = {product_id for _, _, by_product, _ in avoiding for product_id in by_product}
    if not product_ids:
        return {}
    return dict(ctx.db.execute(select(Product.id, Product.name_key).where(Product.id.in_(product_ids))).all())


def _avoiding(eaters: list[tuple[Eater, str]]) -> list[tuple[int, str, dict[int, str], dict[str, str]]]:
    """Per person, once: the products and the groups (with their parts) they avoid, and how strongly."""
    avoiding = []
    for eater, name in eaters:
        by_product: dict[int, str] = {}
        by_group: dict[str, str] = {}
        for row in eater.dislikes:
            if row.product_id is not None:
                targets, into = [row.product_id], by_product
            else:
                targets, into = [row.food_group, *food_groups.PARTS.get(row.food_group, ())], by_group
            for target in targets:
                if into.get(target) != LEVEL_ALLERGY:
                    into[target] = row.level
        avoiding.append((eater.id, name, by_product, by_group))
    return avoiding


def name_conflicts(ctx: GroupContext, recipes: dict[str, list[tuple[str, tuple[str, ...]]]]) -> dict[str, list[dict]]:
    """Like ``conflicts`` for recipes the household has not saved (the catalogue): key -> whom it
    does not suit, from the names of its lines and their food groups.

    ``recipes`` maps a key to [(the product a line names, its food groups)]; the names are what
    ``items`` lists. A disliked product counts
    where a line names it: the same name, or its name as whole words of the line ("Champignons"
    in "braune Champignons")."""
    eaters = [(eater, name) for eater, name in _active(ctx) if eater.dislikes]
    if not eaters or not recipes:
        return {}
    avoiding = _avoiding(eaters)
    keys = _disliked_keys(ctx, avoiding)
    by_line_cache: dict[tuple[str, tuple[str, ...]], list[tuple[int, str, str]]] = {}

    def avoided(line: tuple[str, tuple[str, ...]]) -> list[tuple[int, str, str]]:
        if line in by_line_cache:
            return by_line_cache[line]
        name, groups = line
        name = name_key(name)
        found = []
        for eater_id, eater_name, by_product, by_group in avoiding:
            levels = [
                level
                for product_id, level in by_product.items()
                if (key := keys.get(product_id)) and names_match(key, name)
            ]
            levels += [by_group[group] for group in groups if group in by_group]
            if levels:
                found.append((eater_id, eater_name, LEVEL_ALLERGY if LEVEL_ALLERGY in levels else LEVEL_DISLIKE))
        by_line_cache[line] = found
        return found

    result: dict[str, list[dict]] = {}
    for key, lines in recipes.items():
        by_eater: dict[int, dict] = {}
        for line in lines:
            for eater_id, eater_name, level in avoided(line):
                entry = by_eater.setdefault(
                    eater_id, {"eater_id": eater_id, "name": eater_name, "level": level, "items": []}
                )
                if level == LEVEL_ALLERGY:
                    entry["level"] = LEVEL_ALLERGY
                if line[0] not in entry["items"]:
                    entry["items"].append(line[0])
        if by_eater:
            result[key] = sorted(by_eater.values(), key=lambda e: (e["level"] != LEVEL_ALLERGY, e["name"].casefold()))
    return result


def weight(found: list[dict] | None) -> tuple[int, int]:
    """For sorting suggestions: allergies, then how many people do not like it (fewer first)."""
    if not found:
        return (0, 0)
    return (sum(1 for e in found if e["level"] == LEVEL_ALLERGY), len(found))


def forget_user(db: Session, user_id: int) -> None:
    """An account is deleted: what it avoided goes with it (allergies are health data)."""
    db.execute(delete(Dislike).where(Dislike.eater_id.in_(select(Eater.id).where(Eater.user_id == user_id))))
    db.execute(delete(Eater).where(Eater.user_id == user_id))


def export_rows(db: Session, user_id: int) -> list[dict]:
    """For "my data": what the account avoids, per household."""
    rows = db.execute(
        select(Eater.group_id, Dislike.product_id, Dislike.food_group, Dislike.level, Product.name)
        .join(Dislike, Dislike.eater_id == Eater.id)
        .outerjoin(Product, Product.id == Dislike.product_id)
        .where(Eater.user_id == user_id)
        .order_by(Eater.group_id, Dislike.id)
    )
    return [
        {"group_id": group_id, "product": name, "food_group": group, "level": level}
        for group_id, _product_id, group, level, name in rows
    ]
