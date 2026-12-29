"""DEMO_MODE: one shared account with two sample households, reset every full hour.

The households are typed in through the same services as the routes use (app/services/demo_data.py
has what is typed), so the demo shows the app as it is, parser and all. They depend only on "today"
in the instance's time zone: the same day always gives the same demo (screenshots).

The reset deletes everything except the demo account, its sessions and the instance's keys, so the
app refuses to start in demo mode on a database with any other account. Visitors stay logged in
across a reset; everything they changed is gone.
"""

import asyncio
import contextlib
import logging
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.config import ConfigError, get_default_timezone
from app.db.database import Base
from app.models.plan import MealSlot
from app.models.product import Aisle, Location, Product
from app.models.stock import StockEntry
from app.models.user import ROLE_USER, User, UserSession
from app.repositories.auth_repository import AuthRepository
from app.schemas.kitchen import IngredientLine, RecipeWrite
from app.services import (
    group_service,
    plan_service,
    recipe_service,
    shopping_service,
    staple_service,
    stock_service,
    store_service,
    taste_service,
)
from app.services.access import GroupContext, load_group_context
from app.services.auth_service import AuthService
from app.services.background import ThreadRuns
from app.services.catalog_service import Kitchen, list_aisles
from app.services.demo_data import HOUSEHOLDS, DemoHousehold
from app.services.ingredient_parser import name_key

DEMO_USERNAME = "demo"
# Shown on the login page of the demo; at least MIN_PASSWORD_LENGTH characters
DEMO_PASSWORD = "try-it-out-now"
# Tables that survive a reset (besides the demo account itself)
KEPT_TABLES = {"users", "user_sessions", "instance_keys"}

logger = logging.getLogger(__name__)


def check_database(db: Session) -> None:
    """Refuse a database that has other accounts: a reset would delete them."""
    others = db.scalars(select(User.username).where(User.username != DEMO_USERNAME).limit(3)).all()
    if others:
        raise ConfigError(
            "DEMO_MODE=on deletes all data every hour, but this database has other accounts "
            f"({', '.join(others)}); use a new, empty volume for the demo"
        )


def _demo_user(db: Session) -> User:
    user = AuthRepository(db).get_user_by_username(DEMO_USERNAME)
    if user is None:
        user = AuthService(AuthRepository(db)).create_user(
            DEMO_USERNAME, DEMO_PASSWORD, display_name="Demo", role=ROLE_USER, via="demo"
        )
    return user


def _slot(ctx: GroupContext, meal: str) -> int:
    """The household's first breakfast or snack, or its last main meal (the evening one)."""
    slots = ctx.db.scalars(
        select(MealSlot).where(MealSlot.group_id == ctx.group.id, MealSlot.kind == meal).order_by(MealSlot.position)
    ).all()
    return (slots[-1] if meal == "main" else slots[0]).id


def _product(ctx: GroupContext, name: str) -> int:
    product = ctx.db.scalar(select(Product).where(Product.group_id == ctx.group.id, Product.name_key == name_key(name)))
    if product is None:
        raise LookupError(f"demo: no product {name!r} in {ctx.group.name!r}")
    return product.id


def _location(ctx: GroupContext, position: int | None) -> int | None:
    if position is None:
        return None
    return ctx.db.scalar(select(Location.id).where(Location.group_id == ctx.group.id, Location.position == position))


def _shelve(ctx: GroupContext, product_id: int, position: int) -> None:
    """The product goes into the aisle at ``position``, so the list shows the shop's order."""
    product = ctx.db.get(Product, product_id)
    product.aisle_id = ctx.db.scalar(select(Aisle.id).where(Aisle.group_id == ctx.group.id, Aisle.position == position))


def _fill(ctx: GroupContext, data: DemoHousehold, today: date) -> None:
    def day(offset: int) -> date:
        return today + timedelta(days=offset)

    recipes: dict[str, int] = {}
    for recipe in data.recipes:
        written = RecipeWrite(
            title=recipe.title,
            description=recipe.description,
            servings=recipe.servings,
            prep_minutes=recipe.prep_minutes,
            cook_minutes=recipe.cook_minutes,
            meals=list(recipe.meals),
            tags=list(recipe.tags),
            ingredients=[IngredientLine(text=line) for line in recipe.ingredients],
            steps=list(recipe.steps),
            prep_ahead=recipe.prep_ahead,
        )
        recipes[recipe.key] = recipe_service.create_recipe(ctx, written)[0]["id"]

    for bought in data.pantry:
        stock_service.purchase(
            ctx,
            today,
            text=bought.line,
            best_before=None if bought.best_before is None else day(bought.best_before),
            location_id=_location(ctx, bought.location),
            price_cents=bought.price,
        )

    listed: dict[str, int] = {}
    for line, aisle in data.shopping:
        item, _ = shopping_service.add_text(ctx, line)
        _shelve(ctx, item["product"]["id"], aisle)
        listed[line] = item["id"]
    for line, aisle in data.ticked:
        item, _ = shopping_service.add_text(ctx, line)
        _shelve(ctx, item["product"]["id"], aisle)
        shopping_service.update_item(ctx, item["id"], True, None, None)
        listed[line] = item["id"]
    for line, every_days in data.staples:
        staple_service.save(ctx, today, every_days, item_id=listed[line])

    aisles = [aisle.id for aisle in list_aisles(ctx)]
    for name, way in data.stores:
        store = store_service.create_store(ctx, name)
        if way:
            has = [aisles[position] for position in way]
            order = [(aisle, False) for aisle in has] + [(aisle, True) for aisle in aisles if aisle not in has]
            store_service.set_aisles(ctx, store["id"], order)

    for name, avoids in data.eaters:
        eater = taste_service.create_person(ctx, name)
        taste_service.set_dislikes(ctx, eater["id"], [{"food_group": group, "level": level} for group, level in avoids])

    # Cooked first where nothing was planned; the plan follows, leftovers need their cooking
    entries: dict[tuple[int, str], int] = {}
    planned_cooking = {(cooked.recipe, cooked.day) for cooked in data.cooked if cooked.planned}
    for planned in data.plan:
        if planned.leftovers_of is not None:
            continue
        fields = {"day": day(planned.day), "slot_id": _slot(ctx, planned.meal)}
        if planned.recipe is not None:
            fields |= {"kind": "recipe", "recipe_id": recipes[planned.recipe]}
        elif planned.product is not None:
            fields |= {"kind": "product", "product_id": _product(ctx, planned.product), "amount": planned.amount}
        else:
            fields |= {"kind": "note", "note": planned.note}
        entry, _ = plan_service.create_entry(ctx, fields)
        entries[(planned.day, planned.meal)] = entry["id"]
        if planned.done and (planned.recipe, planned.day) not in planned_cooking:
            plan_service.done(ctx, entry["id"], True)

    for cooked in data.cooked:
        recipe_id = recipes[cooked.recipe]
        entry_id = entries.get((cooked.day, "main")) if cooked.planned else None
        leftovers = None
        if cooked.leftovers:
            leftovers = stock_service.Leftovers(servings=cooked.leftovers, best_before=day(cooked.day + 3))
        recipe_service.mark_cooked(ctx, recipe_id, day(cooked.day), None, [], None, leftovers, entry_id, cooked.note)

    for planned in data.plan:
        if planned.leftovers_of is None:
            continue
        leftover = ctx.db.scalar(
            select(Product.id).where(
                Product.group_id == ctx.group.id, Product.leftover_recipe_id == recipes[planned.leftovers_of]
            )
        )
        plan_service.create_entry(
            ctx,
            {"day": day(planned.day), "slot_id": _slot(ctx, planned.meal), "kind": "leftovers", "product_id": leftover},
        )

    for key, stars in data.ratings.items():
        recipe_service.rate(ctx, recipes[key], stars)

    # What the household said about prices of things it has not put away with one
    kitchen = Kitchen(ctx)
    for line, price in data.prices:
        parsed = kitchen.parse(line)
        product, unit = kitchen.product(parsed.name), kitchen.unit(parsed.unit)
        ctx.db.flush()
        stock_service.set_price(ctx, product.id, price, parsed.amount, unit.id if unit else None)
    ctx.group.weekly_budget_cents = data.weekly_budget
    # What is in its pantry has been bought before
    bought = select(StockEntry.product_id).where(StockEntry.group_id == ctx.group.id)
    ctx.db.execute(update(Product).where(Product.id.in_(bought)).values(times_bought=2))
    ctx.db.commit()


def build(db: Session, user: User, today: date) -> None:
    """The sample households for ``user``, as of ``today``."""
    for data in HOUSEHOLDS:
        group = group_service.create_group(db, user, data.name, data.language)
        # A visitor sees everything there is
        for part in group_service.PARTS:
            setattr(group, part, True)
        _fill(load_group_context(db, user, group.id), data, today)
    db.commit()


def reset(db: Session, now: datetime | None = None) -> None:
    """Delete everything but the demo account and its sessions, then build the sample households."""
    check_database(db)
    user = _demo_user(db)
    for table in reversed(Base.metadata.sorted_tables):
        if table.name not in KEPT_TABLES:
            db.execute(delete(table))
    # Visitors may have changed what the demo lets them change; the password they cannot
    user.password_hash = AuthService.hash_password(DEMO_PASSWORD)
    user.is_active = True
    user.display_name = "Demo"
    user.email = None
    user.locale = None
    user.notify = None
    db.execute(delete(UserSession).where(UserSession.user_id != user.id))
    db.commit()
    today = (now or datetime.now(UTC)).astimezone(get_default_timezone()).date()
    build(db, user, today)


def seconds_until_next_hour(now: datetime) -> float:
    # One second late on purpose: never wake just before the hour
    return 3600 - now.minute * 60 - now.second - now.microsecond / 1_000_000 + 1


class DemoResetScheduler:
    def __init__(
        self,
        session_factory: Callable[[], Session],
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ):
        self.session_factory = session_factory
        self.clock = clock
        self._task: asyncio.Task | None = None
        self._runs = ThreadRuns("demo reset")

    def run_once(self) -> None:
        db = self.session_factory()
        try:
            reset(db, self.clock())
            logger.info("Demo data reset")
        except Exception:  # noqa: BLE001 - logged; the next hour is another try
            logger.exception("Could not reset the demo data")
        finally:
            db.close()

    def start(self) -> None:
        self._task = asyncio.create_task(self._loop(), name="demo-reset")
        logger.info("Demo mode: account %r, data reset every full hour", DEMO_USERNAME)

    async def stop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
        await self._runs.wait()

    async def _loop(self) -> None:
        while True:
            await asyncio.sleep(seconds_until_next_hour(self.clock()))
            await self._runs.run(self.run_once)
