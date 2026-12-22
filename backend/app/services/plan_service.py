"""The meal plan: what a household eats when, what it can cook with what is there, and what it
has to buy for the plan.

A week runs from Monday to Sunday. A day holds entries in the household's meals (breakfast,
lunch, a snack): a recipe for some portions, leftovers from the pantry, something from the
pantry as it is (an apple), or a note ("eating out").

The plan reads the pantry but books nothing by itself: cooking a planned recipe goes through
the cooking mode (recipe_service.mark_cooked), eating leftovers or something from the pantry
takes it out.
"""

import random
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta
from fractions import Fraction

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.orm import selectinload

from app.errors import AppError
from app.models.plan import (
    KIND_LEFTOVERS,
    KIND_NOTE,
    KIND_PRODUCT,
    KIND_RECIPE,
    MEAL_BREAKFAST,
    MEAL_MAIN,
    MealSlot,
    PlanEntry,
)
from app.models.product import Product, Unit
from app.models.recipe import CookLog, Recipe
from app.models.shopping import ShoppingItem
from app.services import (
    cost_service,
    idempotency,
    recipe_service,
    shopping_service,
    stock_service,
    taste_service,
    units,
)
from app.services.access import GroupContext
from app.services.auth_service import utcnow
from app.services.catalog_service import get_product, unit_read
from app.services.ingredient_parser import clean
from app.services.quantity import limited
from app.services.stock_service import Holding

WEEK = 7
# How far ahead "goes well with" looks for planned meals that use what runs out soon
AHEAD_DAYS = 7
# /days answers for at most two months at once
MAX_RANGE_DAYS = 62


def monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


# ---------- Meals ----------


def slot_read(slot: MealSlot) -> dict:
    return {"id": slot.id, "name": slot.name, "position": slot.position, "kind": slot.kind}


def list_slots(ctx: GroupContext) -> list[MealSlot]:
    return list(
        ctx.db.scalars(
            select(MealSlot).where(MealSlot.group_id == ctx.group.id).order_by(MealSlot.position, MealSlot.id)
        )
    )


def get_slot(ctx: GroupContext, slot_id: int) -> MealSlot:
    slot = ctx.db.scalar(select(MealSlot).where(MealSlot.id == slot_id, MealSlot.group_id == ctx.group.id))
    if slot is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "slot_not_found", "Meal not found")
    return slot


def create_slot(ctx: GroupContext, name: str, kind: str | None = None) -> dict:
    last = ctx.db.scalar(select(func.max(MealSlot.position)).where(MealSlot.group_id == ctx.group.id))
    slot = MealSlot(group_id=ctx.group.id, name=clean(name), kind=kind, position=(last if last is not None else -1) + 1)
    ctx.db.add(slot)
    ctx.db.commit()
    return slot_read(slot)


def update_slot(ctx: GroupContext, slot_id: int, fields: dict) -> dict:
    """Rename a meal or say what it is (``kind`` None: something else)."""
    slot = get_slot(ctx, slot_id)
    if fields.get("name"):
        slot.name = clean(fields["name"])
    if "kind" in fields:
        slot.kind = fields["kind"]
    ctx.db.commit()
    return slot_read(slot)


def delete_slot(ctx: GroupContext, slot_id: int) -> None:
    """What was planned for that meal stays on its day, without a meal."""
    slot = get_slot(ctx, slot_id)
    ctx.db.execute(update(PlanEntry).where(PlanEntry.slot_id == slot.id).values(slot_id=None))
    ctx.db.delete(slot)
    ctx.db.commit()


def order_slots(ctx: GroupContext, ids: list[int]) -> list[dict]:
    slots = {slot.id: slot for slot in list_slots(ctx)}
    if sorted(ids) != sorted(slots):
        raise AppError(
            status.HTTP_409_CONFLICT, "slots_changed", "The meals have changed in the meantime; load them again"
        )
    for position, slot_id in enumerate(ids):
        slots[slot_id].position = position
    ctx.db.commit()
    return [slot_read(slot) for slot in list_slots(ctx)]


# ---------- What the pantry covers ----------


@dataclass
class Cover:
    """How far the pantry covers a recipe for some portions."""

    # Ingredients of products the pantry keeps that are not there, or not enough
    missing: int = 0
    short: int = 0
    # Ingredients the pantry cannot tell about: not decided whether kept, or a unit it cannot convert
    unknown: int = 0
    # Products that run out soon and that the recipe would use up
    uses_soon: list[str] = field(default_factory=list)

    def read(self) -> dict:
        return {
            "missing": self.missing,
            "short": self.short,
            "unknown": self.unknown,
            "all_there": self.missing == 0 and self.short == 0 and self.unknown == 0,
            "uses_soon": self.uses_soon,
        }


def cover(found: dict[int, Holding], recipe: Recipe, servings: int, soon: dict[int, str] | None = None) -> Cover:
    """``soon``: product id -> name of what runs out soon (stock_service.expiring)."""
    result = Cover()
    factor = Fraction(servings, recipe.servings)
    # Flour in the dough and in the topping: one product, judged by what all lines need together
    needs: dict[int, list] = {}
    for ingredient in recipe.ingredients:
        needs.setdefault(ingredient.product_id, []).append(ingredient)
    for product_id, ingredients in needs.items():
        holding = found.get(product_id)
        tracked = holding.product.tracked if holding is not None else None
        if tracked is False:
            # Water, ice cubes: never kept
            continue
        if holding is None or tracked is None:
            result.unknown += 1
            continue
        states = [stock_service.ingredient_state(holding, ingredient, factor) for ingredient in ingredients]
        if any(state.state == "unknown" for state in states):
            result.unknown += 1
        elif any(state.state == "missing" for state in states):
            result.missing += 1
        else:
            needed = sum((state.needed or Fraction(0) for state in states), Fraction(0))
            amounts = holding.product.presence_only or all(state.needed is None for state in states)
            if any(state.state == "short" for state in states) or (not amounts and holding.total < needed):
                result.short += 1
        if soon and product_id in soon and soon[product_id] not in result.uses_soon:
            result.uses_soon.append(soon[product_id])
    return result


def _soon(found: dict[int, Holding], today: date) -> dict[int, str]:
    return {item["product_id"]: item["name"] for item in stock_service.expiring(found.values(), today)}


def _recipes(ctx: GroupContext, ids: Iterable[int] | None = None) -> dict[int, Recipe]:
    # Ingredients for the cover; the steps are not shown in the plan
    query = recipe_service._query(ctx, steps=False)
    if ids is not None:
        query = query.where(Recipe.id.in_(list(ids)))
    return {recipe.id: recipe for recipe in ctx.db.scalars(query)}


def suggestions(ctx: GroupContext, servings: int | None, today: date, slot_id: int | None = None) -> list[dict]:
    """ "What can I cook?": every recipe with what the pantry lacks for it. For a meal (``slot_id``)
    that says what it is, the recipes that suit it come first (a recipe that says nothing counts
    as a main meal). Then what suits everyone (an allergy puts a recipe last, each person who does
    not like it a little further back); then what needs nothing bought; among equals, what uses
    up food that runs out soon, then what the household likes better, then what was not cooked
    for longest."""
    kind = get_slot(ctx, slot_id).kind if slot_id is not None else None
    found = stock_service.holdings(ctx)
    soon = _soon(found, today)
    cooked = recipe_service._cooked(ctx)
    ratings = recipe_service._ratings(ctx)
    tastes = taste_service.conflicts(ctx, items=False)
    ranked = []
    for recipe in _recipes(ctx).values():
        judged = cover(found, recipe, servings or recipe.servings, soon)
        summary = {
            **recipe_service._summary(recipe, cooked),
            **recipe_service.rating_fields(ratings.get(recipe.id, []), ctx.user.id),
            "tastes": tastes.get(recipe.id, []),
        }
        fits = kind is not None and kind in (summary["meals"] or [MEAL_MAIN])
        ranked.append(
            (
                (
                    kind is not None and not fits,
                    *taste_service.weight(summary["tastes"]),
                    judged.missing + judged.short,
                    -len(judged.uses_soon),
                    judged.unknown,
                    # Liked better first; not rated counts as in the middle
                    -(summary["rating"] or 3),
                    summary["last_cooked_on"] or date.min,
                    recipe.title.casefold(),
                ),
                {"recipe": summary, "cover": judged.read(), "fits": fits},
            )
        )
    return [item for _, item in sorted(ranked, key=lambda pair: pair[0])]


# ---------- Suggest a week ----------

# The longest stretch one proposal fills
PROPOSAL_DAYS = 14
# Closer than this to the day it was last cooked or is planned, a recipe is held back
REPEAT_DAYS = 14
# Not cooked for this long, a recipe says so
LONG_AGO_DAYS = 28
QUICK_MINUTES = 30
LONG_MINUTES = 60
# How much chance moves a recipe: enough that another ``seed`` gives another week among near equals,
# too little to put a recipe nobody likes before one that uses up the spinach
JITTER = 0.75
# "Cheap": how much the price of a portion moves a recipe (at most, either way), and from which
# share of the usual price on a recipe says that it is cheap
CHEAP_WEIGHT = 1.5
CHEAP_SHARE = 0.75


@dataclass
class _Candidate:
    recipe: Recipe
    summary: dict
    cover: Cover
    # The meals it suits; a recipe that says nothing counts as a main meal
    kinds: list[str]
    # How many people do not like it (nobody is allergic: those recipes are no candidates)
    dislikes: int
    minutes: int | None
    tags: set[str]
    # The days it is on the plan, in and around the stretch
    planned: list[date]
    # What a portion costs, as far as prices are known (only looked up for a cheap week)
    cost: Fraction | None = None


def _proposal_range(start: date, end: date) -> None:
    if end < start or (end - start).days >= PROPOSAL_DAYS:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "range_invalid",
            f"A proposal covers at most {PROPOSAL_DAYS} days",
            max=PROPOSAL_DAYS,
        )


def _known(ctx: GroupContext, today: date, ids: Iterable[int] | None = None):
    """Every recipe (or those of ``ids``) with its summary as the lists show it, and what judges it:
    yields (recipe, summary); ``found`` and ``soon`` are what ``cover`` needs."""
    found = stock_service.holdings(ctx)
    soon = _soon(found, today)
    cooked = recipe_service._cooked(ctx)
    ratings = recipe_service._ratings(ctx)
    tastes = taste_service.conflicts(ctx, items=False)
    recipes = []
    for recipe in _recipes(ctx, ids).values():
        summary = {
            **recipe_service._summary(recipe, cooked),
            **recipe_service.rating_fields(ratings.get(recipe.id, []), ctx.user.id),
            "tastes": tastes.get(recipe.id, []),
        }
        recipes.append((recipe, summary))
    return recipes, found, soon, bool(tastes), bool(cooked)


def _judge(
    c: _Candidate,
    day: date,
    first: date,
    near_tags: list[set[str]],
    used_soon: set[str],
    wished: bool,
    picky: bool,
    history: bool,
    chance: float,
    usual: Fraction | None = None,
) -> tuple[float, list[dict]]:
    """How well a recipe suits a day of the proposal, and the reasons it gives for itself."""
    score = chance
    reasons: list[dict] = []
    if wished:
        score += 3
        reasons.append({"code": "wished"})
    # What runs out soon is used up once, and best early in the week
    fresh = [name for name in c.cover.uses_soon if name not in used_soon]
    if fresh:
        score += min(len(fresh), 2) * (1.0 if (day - first).days <= 2 else 0.5)
        reasons.append({"code": "uses_soon", "names": fresh})
    lacking = c.cover.missing + c.cover.short
    if lacking == 0 and c.cover.unknown == 0 and c.recipe.ingredients:
        score += 1.5
        reasons.append({"code": "all_there"})
    else:
        score -= 0.3 * min(lacking, 5)
    # Not rated counts as in the middle
    rating = c.summary["rating"]
    score += (rating or 3) - 3
    if rating is not None and rating >= 4:
        reasons.append({"code": "liked", "rating": rating})
    last = c.summary["last_cooked_on"]
    nearest = min((abs((day - other).days) for other in [*c.planned, *([last] if last else [])]), default=None)
    if nearest is not None and nearest < REPEAT_DAYS:
        # Held back, not ruled out: a household with five recipes still gets a week
        score -= 3 * (1 - nearest / REPEAT_DAYS)
    elif last is None:
        score += 0.5
        if history:
            reasons.append({"code": "never"})
    else:
        gap = (day - last).days
        score += min(gap / 60, 1.0)
        if gap >= LONG_AGO_DAYS:
            reasons.append({"code": "long_ago", "days": gap})
    if day.weekday() < 5 and c.minutes is not None:
        if c.minutes <= QUICK_MINUTES:
            score += 0.5
            reasons.append({"code": "quick", "minutes": c.minutes})
        elif c.minutes > LONG_MINUTES:
            score -= 0.5
    # Not pasta two days running
    if any(c.tags & tags for tags in near_tags):
        score -= 0.5
    score -= 1.5 * c.dislikes
    if picky and not c.dislikes:
        reasons.append({"code": "suits_all"})
    # A cheap week: against what a portion usually costs here; a recipe without prices stays where it is
    if usual and c.cost is not None:
        share = float(c.cost / usual)
        score += max(-CHEAP_WEIGHT, min(CHEAP_WEIGHT, CHEAP_WEIGHT * (1 - share)))
        if share <= CHEAP_SHARE:
            # Asked for, so said early: only the first few reasons are shown
            reasons.insert(1 if wished else 0, {"code": "cheap", "cents": cost_service.cents(c.cost)})
    return score, reasons


def _proposed(day: date, slot_id: int | None, summary: dict, servings: int, judged: Cover, reasons: list[dict]) -> dict:
    return {
        "day": day,
        "slot_id": slot_id,
        "recipe": summary,
        "servings": servings,
        "cover": judged.read(),
        "reasons": reasons,
        "kept": False,
    }


def propose(
    ctx: GroupContext,
    start: date,
    end: date,
    slot_ids: list[int],
    today: date,
    servings: int | None = None,
    seed: int = 0,
    keep: list[dict] | None = None,
    skip: Iterable[int] = (),
    prefer: Iterable[int] = (),
    avoid: Iterable[int] = (),
    cheap: bool = False,
) -> dict:
    """ "Suggest a week": a recipe for every free meal of ``slot_ids`` from ``start`` to ``end``
    (today at the earliest). Saves nothing; what is taken over is planned like anything else.

    A recipe someone is allergic to is never proposed, nor one that is on the plan in these days
    already, and none twice. Among the rest each day takes what suits it best: what uses up food that
    runs out soon (early in the week first), what the pantry covers, what the household likes, what
    was not cooked for long, what is quick on a working day, what differs from the day before; a
    recipe someone does not like or that was cooked or is planned within two weeks is held back.
    Every proposal says why (``reasons``).

    The same ``seed`` gives the same week. ``keep`` holds proposals that stay as they are
    ({day, slot_id, recipe_id}) and ``skip`` recipes not wanted, so "another one" for a day sends
    the rest as ``keep``, the rejected ones as ``skip`` and the next ``seed``. ``prefer`` and
    ``avoid`` carry a wish (plan_ai): preferred recipes move forward, avoided ones are left out.
    ``cheap`` puts recipes forward whose portion costs less than the household's recipes usually
    do (the median of those with prices), and holds dearer ones back.

    The pantry is judged as it is today: that Monday's dinner uses the eggs Wednesday's counts on
    shows when shopping for the plan."""
    _proposal_range(start, end)
    slots = sorted(
        {slot_id: get_slot(ctx, slot_id) for slot_id in slot_ids}.values(), key=lambda slot: (slot.position, slot.id)
    )
    around = _entries_between(ctx, start - timedelta(days=REPEAT_DAYS), end + timedelta(days=REPEAT_DAYS))
    taken = {(entry.day, entry.slot_id) for entry in around if entry.slot_id is not None}
    planned: dict[int, list[date]] = {}
    for entry in around:
        if entry.kind == KIND_RECIPE and entry.recipe_id is not None:
            planned.setdefault(entry.recipe_id, []).append(entry.day)

    recipes, found, soon, picky, history = _known(ctx, today)
    candidates: dict[int, _Candidate] = {}
    for recipe, summary in recipes:
        allergies, dislikes = taste_service.weight(summary["tastes"])
        if allergies:
            continue
        candidates[recipe.id] = _Candidate(
            recipe=recipe,
            summary=summary,
            cover=cover(found, recipe, servings or recipe.servings, soon),
            kinds=summary["meals"] or [MEAL_MAIN],
            dislikes=dislikes,
            minutes=(recipe.prep_minutes or 0) + (recipe.cook_minutes or 0) or None,
            tags={tag.casefold() for tag in summary["tags"]},
            planned=planned.get(recipe.id, []),
            cost=cost_service.per_serving(recipe) if cheap else None,
        )
    priced = sorted(c.cost for c in candidates.values() if c.cost is not None)
    usual = priced[len(priced) // 2] if priced else None

    first = max(start, today)
    days = [first + timedelta(days=offset) for offset in range((end - first).days + 1)]
    out = set(skip) | set(avoid)
    wished = set(prefer)
    picks: dict[tuple[date, int], dict] = {}
    tags_on: dict[date, list[set[str]]] = {}
    used: set[int] = set()
    used_soon: set[str] = set()

    def near(day: date) -> list[set[str]]:
        return [tags for offset in (-1, 0, 1) for tags in tags_on.get(day + timedelta(days=offset), [])]

    def take(day: date, slot_id: int, c: _Candidate, reasons: list[dict], kept: bool) -> None:
        picks[(day, slot_id)] = {
            **_proposed(day, slot_id, c.summary, servings or c.recipe.servings, c.cover, reasons),
            "kept": kept,
        }
        tags_on.setdefault(day, []).append(c.tags)
        used.add(c.recipe.id)
        used_soon.update(c.cover.uses_soon)

    def judge(c: _Candidate, day: date, slot_id: int) -> tuple[float, list[dict]]:
        # A random number of its own per recipe, day and meal: keeping one day does not move the others
        chance = random.Random(f"{seed}:{c.recipe.id}:{day.isoformat()}:{slot_id}").random() * JITTER
        return _judge(c, day, first, near(day), used_soon, c.recipe.id in wished, picky, history, chance, usual)

    wanted_slots = {slot.id for slot in slots}
    for item in keep or []:
        spot = (item["day"], item["slot_id"])
        c = candidates.get(item["recipe_id"])
        if c is None or c.recipe.id in used or spot in taken or spot in picks:
            continue
        if item["day"] not in days or item["slot_id"] not in wanted_slots:
            continue
        take(*spot, c, judge(c, *spot)[1], True)

    still_open: list[dict] = []
    for day in days:
        for slot in slots:
            if (day, slot.id) in taken or (day, slot.id) in picks:
                continue
            best: tuple[float, str, _Candidate, list[dict]] | None = None
            for c in candidates.values():
                if c.recipe.id in used or c.recipe.id in out:
                    continue
                if slot.kind is not None and slot.kind not in c.kinds:
                    continue
                if any(start <= other <= end for other in c.planned):
                    continue
                score, reasons = judge(c, day, slot.id)
                title = c.recipe.title.casefold()
                if best is None or (score, best[1]) > (best[0], title):
                    best = (score, title, c, reasons)
            if best is None:
                still_open.append({"day": day, "slot_id": slot.id})
            else:
                take(day, slot.id, best[2], best[3], False)

    order = {slot.id: index for index, slot in enumerate(slots)}
    items = [picks[spot] for spot in sorted(picks, key=lambda spot: (spot[0], order[spot[1]]))]
    return {"start": start, "end": end, "items": items, "open": still_open}


def repeat(ctx: GroupContext, source: date, start: date, end: date, today: date) -> dict:
    """ "Repeat a week": the recipes of the week of ``source``, each on its weekday and in its meal
    between ``start`` and ``end`` (today at the earliest), where that meal is still free. In the
    shape of a proposal; saves nothing. Leftovers, notes and things from the pantry are not repeated."""
    _proposal_range(start, end)
    shift = monday(start) - monday(source)
    first = max(start, today)
    past = _entries_between(ctx, monday(source), monday(source) + timedelta(days=WEEK - 1))
    wanted = [entry for entry in past if entry.kind == KIND_RECIPE and entry.recipe_id is not None]
    taken = {(entry.day, entry.slot_id) for entry in _entries_between(ctx, start, end) if entry.slot_id is not None}
    recipes, found, soon, _, _ = _known(ctx, today, {entry.recipe_id for entry in wanted})
    known = {recipe.id: (recipe, summary) for recipe, summary in recipes}
    items = []
    for entry in wanted:
        day = entry.day + shift
        if not first <= day <= end or (day, entry.slot_id) in taken or entry.recipe_id not in known:
            continue
        recipe, summary = known[entry.recipe_id]
        portions = entry.servings or recipe.servings
        items.append(
            _proposed(
                day, entry.slot_id, summary, portions, cover(found, recipe, portions, soon), [{"code": "repeated"}]
            )
        )
    items.sort(key=lambda item: item["day"])
    return {"start": start, "end": end, "items": items, "open": []}


# ---------- Tomorrow ----------


def _thaw(holding: Holding, needed: Fraction | None, frozen: set[int]) -> bool:
    """Whether what the recipe needs is only there in the freezer (or not enough of it outside)."""
    inside = [entry for entry in holding.entries if entry.location_id in frozen]
    if not inside:
        return False
    outside = [entry for entry in holding.entries if entry.location_id not in frozen]
    if needed is None or holding.product.presence_only:
        return not outside
    return sum((entry.amount or Fraction(0) for entry in outside), Fraction(0)) < needed


def tomorrow(ctx: GroupContext, today: date, found: dict[int, Holding] | None = None) -> list[dict]:
    """What to do today for tomorrow's recipes: take out of the freezer, the recipe's own note
    ("soak the beans"), and what is missing and not on the shopping list yet."""
    day = today + timedelta(days=1)
    tomorrows = [entry for entry in _entries_between(ctx, day, day) if entry.done_at is None]
    planned = [entry for entry in tomorrows if entry.kind == KIND_RECIPE and entry.recipe_id is not None]
    eaten = [entry for entry in tomorrows if entry.kind == KIND_LEFTOVERS and entry.product_id is not None]
    pantry = [entry for entry in tomorrows if entry.kind == KIND_PRODUCT and entry.product_id is not None]
    if not planned and not eaten and not pantry:
        return []
    found = stock_service.holdings(ctx) if found is None else found
    recipes = _recipes(ctx, {entry.recipe_id for entry in planned})
    frozen = {location.id for location in stock_service.list_locations(ctx) if location.frozen}
    listed = _listed(
        ctx, {i.product_id for r in recipes.values() for i in r.ingredients} | {e.product_id for e in pantry}
    )
    result = []
    for entry in planned:
        recipe = recipes[entry.recipe_id]
        factor = Fraction(entry.servings or recipe.servings, recipe.servings)
        thaw: list[str] = []
        missing: list[str] = []
        needs: dict[int, list] = {}
        for ingredient in recipe.ingredients:
            needs.setdefault(ingredient.product_id, []).append(ingredient)
        for product_id, ingredients in needs.items():
            holding = found.get(product_id)
            if holding is None or holding.product.tracked is not True:
                continue
            states = [stock_service.ingredient_state(holding, ingredient, factor) for ingredient in ingredients]
            name = holding.product.name
            if any(state.state in ("missing", "short") for state in states):
                if product_id not in listed and name not in missing:
                    missing.append(name)
            if holding.present and frozen:
                amounts = [state.needed for state in states]
                needed = None if any(a is None for a in amounts) else sum(amounts, Fraction(0))
                if _thaw(holding, needed, frozen):
                    thaw.append(name)
        ahead = _cook_ahead(entry)
        if thaw or missing or recipe.prep_ahead or ahead:
            result.append(
                {
                    "entry_id": entry.id,
                    "recipe_id": recipe.id,
                    "title": recipe.title,
                    "thaw": thaw,
                    "prep_ahead": recipe.prep_ahead,
                    "missing": missing,
                    "cook_ahead": ahead,
                }
            )
    # Leftovers planned for tomorrow that are only in the freezer: take them out today
    for entry in eaten:
        holding = found.get(entry.product_id)
        if holding is None or not holding.present or not frozen:
            continue
        if _thaw(holding, Fraction(entry.servings) if entry.servings else None, frozen):
            result.append(
                {
                    "entry_id": entry.id,
                    "recipe_id": holding.product.leftover_recipe_id,
                    "title": _title(entry),
                    "thaw": [_title(entry)],
                    "prep_ahead": None,
                    "missing": [],
                    "cook_ahead": None,
                }
            )
    # Something from the pantry for tomorrow: missing and not on the list, or only in the freezer
    for entry in pantry:
        holding = found.get(entry.product_id)
        if holding is None or holding.product.tracked is not True:
            continue
        state = stock_service.ingredient_state(holding, entry, Fraction(1))
        name = holding.product.name
        missing = [name] if state.state in ("missing", "short") and entry.product_id not in listed else []
        thaw = [name] if holding.present and frozen and _thaw(holding, state.needed, frozen) else []
        if missing or thaw:
            result.append(
                {
                    "entry_id": entry.id,
                    "recipe_id": None,
                    "title": name,
                    "thaw": thaw,
                    "prep_ahead": None,
                    "missing": missing,
                    "cook_ahead": None,
                }
            )
    return result


def _open_meals(entry: PlanEntry) -> list[PlanEntry]:
    """The meals a recipe is cooked ahead for that have not been eaten yet."""
    return [meal for meal in entry.prep_meals if meal.done_at is None]


def _cook_ahead(entry: PlanEntry) -> int | None:
    """Portions to cook for a recipe cooked ahead (for later meals or the freezer); None for a plain one."""
    if entry.kind != KIND_RECIPE or not (entry.prep_meals or entry.freeze):
        return None
    return entry.servings


# ---------- Entries ----------


def find_entry(ctx: GroupContext, entry_id: int) -> PlanEntry | None:
    return ctx.db.scalar(select(PlanEntry).where(PlanEntry.id == entry_id, PlanEntry.group_id == ctx.group.id))


def get_entry(ctx: GroupContext, entry_id: int) -> PlanEntry:
    entry = find_entry(ctx, entry_id)
    if entry is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "plan_entry_not_found", "This is no longer on the plan")
    return entry


def _leftover_product(ctx: GroupContext, product_id: int) -> Product:
    product = get_product(ctx, product_id)
    # A recipe that has been deleted leaves its leftovers without the link, but with their key
    if product.leftover_recipe_id is None and not product.name_key.startswith(stock_service.LEFTOVER_MARK):
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "not_leftovers", "This product holds no leftovers")
    return product


def _pantry_product(ctx: GroupContext, product_id: int) -> Product:
    product = get_product(ctx, product_id)
    # Leftovers are planned as leftovers, in portions
    if product.leftover_recipe_id is not None or product.name_key.startswith(stock_service.LEFTOVER_MARK):
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "plan_leftovers", "Plan leftovers as leftovers")
    return product


def _title(entry: PlanEntry) -> str | None:
    if entry.kind == KIND_RECIPE:
        return entry.recipe.title if entry.recipe is not None else entry.title
    if entry.kind in (KIND_LEFTOVERS, KIND_PRODUCT):
        return entry.product.name if entry.product is not None else entry.title
    return entry.note


def _product_state(entry: PlanEntry, found: dict[int, Holding] | None) -> str | None:
    """Something from the pantry: enough, short, missing, or unknown (a unit the pantry cannot
    convert); None when the pantry does not keep count of it."""
    if entry.kind != KIND_PRODUCT or entry.product is None or found is None:
        return None
    holding = found.get(entry.product_id)
    if holding is None or holding.product.tracked is not True:
        return None
    return stock_service.ingredient_state(holding, entry, Fraction(1)).state


def entry_read(
    entry: PlanEntry,
    found: dict[int, Holding] | None = None,
    recipes: dict[int, Recipe] | None = None,
    cooked: dict | None = None,
) -> dict:
    """``found`` and ``recipes``: what the pantry has and the recipes with their ingredients, for the cover."""
    recipe = (recipes or {}).get(entry.recipe_id) if entry.recipe_id is not None else None
    judged = None
    if entry.kind == KIND_RECIPE and recipe is not None and found is not None and entry.done_at is None:
        judged = cover(found, recipe, entry.servings or recipe.servings).read()
    leftovers = None
    if entry.kind == KIND_LEFTOVERS and entry.product_id is not None and found is not None:
        holding = found.get(entry.product_id)
        entries = holding.entries if holding is not None else []
        dates = [item.best_before for item in entries if item.best_before is not None]
        leftovers = {"available": holding.total if holding else Fraction(0), "best_before": min(dates, default=None)}
    return {
        "id": entry.id,
        "day": entry.day,
        "slot_id": entry.slot_id,
        "position": entry.position,
        "kind": entry.kind,
        "title": _title(entry),
        "recipe": recipe_service._summary(recipe, cooked or {}) if recipe is not None else None,
        "product_id": entry.product_id,
        "amount": entry.amount,
        "unit": unit_read(entry.unit),
        "stock_state": _product_state(entry, found) if entry.done_at is None else None,
        "servings": entry.servings,
        "note": entry.note,
        "done": entry.done_at is not None,
        "shopped": entry.shopped_at is not None,
        "cover": judged,
        "leftovers": leftovers,
        "prep": _prep_read(entry),
        "prep_entry": _prep_entry_read(entry),
        "version": entry.version,
    }


def _prep_read(entry: PlanEntry) -> dict | None:
    """A recipe cooked ahead: the meals it is for, and how many portions go where when it is cooked.

    Portions for meals further away than leftovers keep in the fridge go into the freezer, with
    those frozen on purpose."""
    if entry.kind != KIND_RECIPE or not (entry.prep_meals or entry.freeze):
        return None
    fridge, freezer = 0, entry.freeze or 0
    for meal in _open_meals(entry):
        keeps = (meal.product.shelf_days if meal.product is not None else None) or stock_service.LEFTOVER_DAYS
        if (meal.day - entry.day).days > keeps:
            freezer += meal.servings or 0
        else:
            fridge += meal.servings or 0
    return {
        "meals": [
            {
                "id": meal.id,
                "day": meal.day,
                "slot_id": meal.slot_id,
                "servings": meal.servings,
                "done": meal.done_at is not None,
            }
            for meal in entry.prep_meals
        ],
        "freeze": entry.freeze or 0,
        "leftovers": fridge + freezer,
        "to_freezer": freezer,
    }


def _prep_entry_read(entry: PlanEntry) -> dict | None:
    """Leftovers of a recipe cooked ahead: the day it is (or was) cooked."""
    cook = entry.prep_entry
    if cook is None:
        return None
    return {"id": cook.id, "day": cook.day, "slot_id": cook.slot_id, "done": cook.done_at is not None}


def _entries_between(ctx: GroupContext, start: date, end: date) -> list[PlanEntry]:
    """Entries from ``start`` to ``end`` (both included), in the order of the day."""
    return list(
        ctx.db.scalars(
            select(PlanEntry)
            .outerjoin(MealSlot, MealSlot.id == PlanEntry.slot_id)
            .where(PlanEntry.group_id == ctx.group.id, PlanEntry.day >= start, PlanEntry.day <= end)
            .options(
                selectinload(PlanEntry.product),
                selectinload(PlanEntry.unit),
                selectinload(PlanEntry.recipe),
                selectinload(PlanEntry.prep_entry),
                selectinload(PlanEntry.prep_meals).selectinload(PlanEntry.product),
            )
            .order_by(PlanEntry.day, MealSlot.position.is_(None), MealSlot.position, PlanEntry.position, PlanEntry.id)
        )
    )


def _read_one(ctx: GroupContext, entry: PlanEntry) -> dict:
    recipes = _recipes(ctx, [entry.recipe_id]) if entry.recipe_id is not None else {}
    # Only the products this entry is about
    wanted = {ingredient.product_id for recipe in recipes.values() for ingredient in recipe.ingredients}
    if entry.product_id is not None:
        wanted.add(entry.product_id)
    found = stock_service.holdings(ctx, wanted)
    return entry_read(entry, found, recipes, recipe_service._cooked(ctx, entry.recipe_id))


def week(ctx: GroupContext, start: date, today: date) -> dict:
    start = monday(start)
    entries = _entries_between(ctx, start, start + timedelta(days=WEEK - 1))
    ahead = [
        entry
        for entry in _entries_between(ctx, today, today + timedelta(days=AHEAD_DAYS))
        if entry.done_at is None and entry.kind != KIND_NOTE
    ]
    found = stock_service.holdings(ctx)
    recipes = _recipes(ctx, {entry.recipe_id for entry in entries + ahead if entry.recipe_id is not None})
    cooked = recipe_service._cooked(ctx)
    uses: dict[int, set[int]] = {}
    for recipe in recipes.values():
        uses[recipe.id] = {ingredient.product_id for ingredient in recipe.ingredients}
    expiring = []
    for item in stock_service.expiring(found.values(), today):
        planned = [
            {"entry_id": entry.id, "day": entry.day, "title": _title(entry)}
            for entry in ahead
            if (entry.kind in (KIND_LEFTOVERS, KIND_PRODUCT) and entry.product_id == item["product_id"])
            or (entry.recipe_id is not None and item["product_id"] in uses.get(entry.recipe_id, set()))
        ]
        expiring.append({**item, "planned": planned})
    return {
        "start": start,
        "today": today,
        "slots": [slot_read(slot) for slot in list_slots(ctx)],
        "entries": [entry_read(entry, found, recipes, cooked) for entry in entries],
        "expiring": expiring,
        "leftovers": _leftovers(found),
        "tomorrow": tomorrow(ctx, today, found),
        "cost": cost_service.of_entries(ctx, entries, recipes),
    }


def _leftovers(found: dict[int, Holding]) -> list[dict]:
    """Leftovers in the pantry, to plan: the earliest date first."""
    result = []
    for holding in found.values():
        if holding.product.leftover_recipe_id is None or not holding.entries:
            continue
        dates = [entry.best_before for entry in holding.entries if entry.best_before is not None]
        result.append(
            {
                "product_id": holding.product.id,
                "name": holding.product.name,
                "recipe_id": holding.product.leftover_recipe_id,
                "available": holding.total,
                "best_before": min(dates, default=None),
            }
        )
    return sorted(result, key=lambda item: (item["best_before"] or date.max, item["name"]))


def _next_position(ctx: GroupContext, day: date, slot_id: int | None) -> int:
    last = ctx.db.scalar(
        select(func.max(PlanEntry.position)).where(
            PlanEntry.group_id == ctx.group.id,
            PlanEntry.day == day,
            PlanEntry.slot_id.is_(None) if slot_id is None else PlanEntry.slot_id == slot_id,
        )
    )
    return (last if last is not None else -1) + 1


def create_entry(ctx: GroupContext, data: dict, key: str | None = None) -> tuple[dict, bool]:
    """Returns the entry and whether an earlier request with ``key`` had made it already."""
    if (earlier := idempotency.previous(ctx, key, "plan")) is not None:
        return _read_one(ctx, idempotency.load(ctx, earlier, get_entry)), True
    slot_id = get_slot(ctx, data["slot_id"]).id if data.get("slot_id") is not None else None
    entry = PlanEntry(
        group_id=ctx.group.id,
        day=data["day"],
        slot_id=slot_id,
        kind=data["kind"],
        created_by=ctx.user.id,
        position=_next_position(ctx, data["day"], slot_id),
    )
    if entry.kind == KIND_RECIPE:
        if data.get("recipe_id") is None:
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "recipe_needed", "Which recipe?")
        recipe = recipe_service.get_recipe(ctx, data["recipe_id"])
        entry.recipe, entry.title = recipe, recipe.title
        entry.servings = data.get("servings") or recipe.servings
    elif entry.kind == KIND_LEFTOVERS:
        if data.get("product_id") is None:
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "leftovers_needed", "Which leftovers?")
        product = _leftover_product(ctx, data["product_id"])
        entry.product, entry.title = product, product.name
        entry.servings = data.get("servings")
        if entry.servings is None:
            total = stock_service.Holding(product, stock_service._entries(ctx, [product.id])).total
            entry.servings = max(1, int(total))
    elif entry.kind == KIND_PRODUCT:
        if data.get("product_id") is None:
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "product_needed", "Which product?")
        product = _pantry_product(ctx, data["product_id"])
        entry.product, entry.title = product, product.name
        entry.amount = data.get("amount")
        entry.unit = stock_service._get_unit(ctx, data.get("unit_id"))
    else:
        if not data.get("note"):
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "note_needed", "What is planned?")
    entry.note = data.get("note")
    ctx.db.add(entry)
    ctx.db.flush()
    entry_id = idempotency.commit(ctx, key, "plan", entry.id)
    return _read_one(ctx, get_entry(ctx, entry_id)), entry_id != entry.id


def update_entry(ctx: GroupContext, entry_id: int, fields: dict) -> dict:
    """Move an entry to another day or meal, change its portions or note. A ``version`` that is not
    the entry's any more is refused: someone changed it in the meantime."""
    entry = get_entry(ctx, entry_id)
    if fields.get("version") is not None and fields["version"] != entry.version:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "changed_elsewhere",
            "This was changed on another device in the meantime",
            version=entry.version,
        )
    moved = False
    if "day" in fields and fields["day"] is not None and fields["day"] != entry.day:
        _prep_order(entry, fields["day"])
        entry.day, moved = fields["day"], True
    if "slot_id" in fields and fields["slot_id"] != entry.slot_id:
        entry.slot_id = None if fields["slot_id"] is None else get_slot(ctx, fields["slot_id"]).id
        moved = True
    if fields.get("position") is not None:
        entry.position = fields["position"]
    elif moved:
        entry.position = _next_position(ctx, entry.day, entry.slot_id)
    if fields.get("servings") is not None and fields["servings"] != entry.servings:
        ahead = sum(meal.servings or 0 for meal in _open_meals(entry)) + (entry.freeze or 0)
        if entry.kind == KIND_RECIPE and fields["servings"] < ahead:
            raise AppError(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "prep_servings",
                "Fewer portions than the meals it is cooked ahead for",
                servings=ahead,
            )
        entry.servings = fields["servings"]
        # What was put on the list was for the old portions
        entry.shopped_at = None
    if entry.kind == KIND_PRODUCT and ("amount" in fields or "unit_id" in fields):
        amount = fields.get("amount", entry.amount)
        unit_id = fields.get("unit_id", entry.unit_id)
        if amount != entry.amount or unit_id != entry.unit_id:
            entry.amount = amount
            entry.unit = stock_service._get_unit(ctx, unit_id)
            entry.shopped_at = None
    if "note" in fields:
        if entry.kind == KIND_NOTE and not fields["note"]:
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "note_needed", "What is planned?")
        entry.note = fields["note"]
    entry.version += 1
    ctx.db.commit()
    return _read_one(ctx, entry)


def _prep_order(entry: PlanEntry, day: date) -> None:
    """A recipe is cooked before the meals it is cooked ahead for, and they come after it."""
    meals = _open_meals(entry) if entry.kind == KIND_RECIPE else []
    if entry.done_at is None and meals and day > min(meal.day for meal in meals):
        raise AppError(
            status.HTTP_409_CONFLICT,
            "prep_after_meal",
            "It is cooked ahead for an earlier meal; move that meal first",
            day=min(meal.day for meal in meals).isoformat(),
        )
    cook = entry.prep_entry
    if cook is not None and cook.done_at is None and day < cook.day:
        raise AppError(
            status.HTTP_409_CONFLICT, "prep_before_cook", "These leftovers are cooked later", day=cook.day.isoformat()
        )


def delete_entry(ctx: GroupContext, entry_id: int, with_meals: bool = True) -> None:
    """A recipe cooked ahead takes the meals it was for along, unless ``with_meals`` is False:
    then they stay as leftovers to eat."""
    entry = get_entry(ctx, entry_id)
    for meal in entry.prep_meals:
        if with_meals and meal.done_at is None:
            ctx.db.delete(meal)
        else:
            meal.prep_entry_id = None
    ctx.db.flush()
    ctx.db.delete(entry)
    ctx.db.commit()


def set_prep(ctx: GroupContext, entry_id: int, meals: list[dict], freeze: int, version: int | None) -> dict:
    """Cook a planned recipe ahead: its leftovers are planned for ``meals`` (day, meal, portions)
    and ``freeze`` more portions go into the freezer. Replaces what was planned with it before
    (meals already eaten stay); no meals and nothing to freeze make it a plain recipe again.
    The entry's portions are those of its own meal plus all that is cooked ahead."""
    entry = get_entry(ctx, entry_id)
    if version is not None and version != entry.version:
        raise AppError(
            status.HTTP_409_CONFLICT,
            "changed_elsewhere",
            "This was changed on another device in the meantime",
            version=entry.version,
        )
    if entry.kind != KIND_RECIPE or entry.recipe is None:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "prep_recipe_only", "Only a recipe is cooked ahead")
    if entry.done_at is not None:
        raise AppError(
            status.HTTP_409_CONFLICT, "prep_cooked", "It has been cooked already; plan its leftovers instead"
        )
    for meal in meals:
        if meal["day"] < entry.day:
            raise AppError(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "prep_before_cook",
                "A meal cooked ahead comes after the day it is cooked",
                day=entry.day.isoformat(),
            )
        if meal.get("slot_id") is not None:
            get_slot(ctx, meal["slot_id"])
    # The portions for the meal it is cooked for stay; the rest is what was cooked ahead before
    before = sum(meal.servings or 0 for meal in _open_meals(entry)) + (entry.freeze or 0)
    own = max(0, (entry.servings or 0) - before)
    for meal in _open_meals(entry):
        entry.prep_meals.remove(meal)
        ctx.db.delete(meal)
    ctx.db.flush()
    if meals:
        product = stock_service.leftover_product(ctx, entry.recipe)
        for meal in meals:
            entry.prep_meals.append(
                PlanEntry(
                    group_id=ctx.group.id,
                    day=meal["day"],
                    slot_id=meal.get("slot_id"),
                    position=_next_position(ctx, meal["day"], meal.get("slot_id")),
                    kind=KIND_LEFTOVERS,
                    product=product,
                    title=product.name,
                    servings=meal["servings"],
                    created_by=ctx.user.id,
                )
            )
            ctx.db.flush()
    entry.freeze = freeze or None
    servings = max(1, own + sum(meal["servings"] for meal in meals) + freeze)
    if servings != entry.servings:
        entry.servings = servings
        # What was put on the list was for the old portions
        entry.shopped_at = None
    entry.version += 1
    ctx.db.commit()
    ctx.db.refresh(entry)
    return _read_one(ctx, entry)


def done(ctx: GroupContext, entry_id: int, is_done: bool) -> dict:
    """Mark an entry eaten (or not). Leftovers and things from the pantry marked eaten are taken out
    of the pantry, as their own batch."""
    entry = get_entry(ctx, entry_id)
    booked = {"batch": None, "short": []}
    if is_done and entry.done_at is None:
        entry.done_at = utcnow()
        if entry.kind == KIND_LEFTOVERS and entry.product is not None:
            booked = stock_service.eat_leftovers(ctx, entry.product, entry.servings)
        elif entry.kind == KIND_PRODUCT and entry.product is not None:
            booked = stock_service.eat_product(ctx, entry.product, entry.amount, entry.unit)
    elif not is_done:
        entry.done_at = None
    entry.version += 1
    ctx.db.commit()
    return {**_read_one(ctx, entry), **booked}


def cooked(entry: PlanEntry, log: CookLog) -> None:
    """The planned recipe was cooked (the caller commits)."""
    entry.done_at = utcnow()
    entry.cook_log_id = log.id
    entry.version += 1


# ---------- Shopping for the plan ----------


@dataclass
class Need:
    """What the plan needs of one product, in one unit."""

    product: Product
    unit: Unit | None
    # None: some, without an amount ("Salz")
    amount: Fraction | None
    recipes: list[str] = field(default_factory=list)
    entry_ids: list[int] = field(default_factory=list)


def _add_need(needs: list[Need], product: Product, amount: Fraction | None, unit: Unit | None) -> Need:
    """Into a need of the same product it can be added to, else a new one."""
    for need in needs:
        if amount is None and need.amount is None:
            return need
        if amount is not None and need.amount is not None:
            if (more := units.convert(product, amount, unit, need.unit)) is not None:
                need.amount = limited(need.amount + more)
                return need
    # Counted in the pantry: start in its unit, so that what is there can be taken off
    if amount is not None and product.tracked and product.stock_unit is not None:
        counted = units.in_stock_unit(product, amount, unit)
        if counted is not None:
            amount, unit = limited(counted), product.stock_unit
    need = Need(product, unit, amount)
    needs.append(need)
    return need


def _listed(ctx: GroupContext, product_ids: Iterable[int]) -> dict[int, list[ShoppingItem]]:
    """Lines of the shopping list that are still to buy or bought but not put away yet."""
    rows = ctx.db.scalars(
        select(ShoppingItem)
        .where(
            ShoppingItem.group_id == ctx.group.id,
            ShoppingItem.product_id.in_(list(product_ids)),
            ShoppingItem.stocked_at.is_(None),
        )
        .options(selectinload(ShoppingItem.unit), selectinload(ShoppingItem.product))
        .order_by(ShoppingItem.id)
    )
    found: dict[int, list[ShoppingItem]] = {}
    for item in rows:
        found.setdefault(item.product_id, []).append(item)
    return found


def _need_state(need: Need, holding: Holding | None, in_stock: Fraction | None) -> str | None:
    """What the pantry has towards a need, in the words of an ingredient (stock_service.ingredient_state);
    ``in_stock`` is what the needs before this one left of it. None when the pantry keeps no count."""
    if holding is None:
        return None
    if need.product.presence_only or need.amount is None or not holding.present:
        return "enough" if holding.present else "missing"
    if in_stock is None:
        return "unknown"
    if in_stock >= need.amount:
        return "enough"
    return "short" if in_stock > 0 else "missing"


def shopping_preview(ctx: GroupContext, start: date, end: date, entry_ids: list[int] | None) -> dict:
    """What the plan from ``start`` to ``end`` needs, minus what is there and what is on the list already.

    Without ``entry_ids``, every recipe and everything from the pantry not yet eaten and not yet
    put on the list counts.
    """
    if end < start:
        start, end = end, start
    if end - start > timedelta(days=62):
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "range_too_long", "At most two months at once")
    planned = [
        entry
        for entry in _entries_between(ctx, start, end)
        if entry.done_at is None
        and (
            (entry.kind == KIND_RECIPE and entry.recipe_id is not None)
            or (entry.kind == KIND_PRODUCT and entry.product_id is not None)
        )
    ]
    wanted = {entry.id for entry in planned if entry.shopped_at is None} if entry_ids is None else set(entry_ids)
    chosen = [entry for entry in planned if entry.id in wanted]
    recipes = _recipes(ctx, {entry.recipe_id for entry in chosen if entry.recipe_id is not None})
    needs: dict[int, list[Need]] = {}
    for entry in chosen:
        if entry.kind == KIND_PRODUCT:
            product = entry.product
            if product.tracked is False:
                continue
            amount = None if product.presence_only else entry.amount
            need = _add_need(needs.setdefault(product.id, []), product, amount, entry.unit)
            if entry.id not in need.entry_ids:
                need.entry_ids.append(entry.id)
            continue
        recipe = recipes[entry.recipe_id]
        factor = Fraction(entry.servings or recipe.servings, recipe.servings)
        for ingredient in recipe.ingredients:
            product = ingredient.product
            amount = None if ingredient.amount is None else limited(ingredient.amount * factor)
            if product.presence_only:
                # Salt is there or not, however much of it a recipe takes
                amount = None
            need = _add_need(needs.setdefault(product.id, []), product, amount, ingredient.unit)
            if recipe.title not in need.recipes:
                need.recipes.append(recipe.title)
            if entry.id not in need.entry_ids:
                need.entry_ids.append(entry.id)
    found = stock_service.holdings(ctx)
    listed = _listed(ctx, needs)
    lines = []
    for product_id, product_needs in needs.items():
        holding = found.get(product_id)
        product = product_needs[0].product
        kept = product.tracked is True and holding is not None
        left = holding.total if kept else Fraction(0)
        on_list = listed.get(product_id, [])
        list_left = {item.id: item.amount for item in on_list}
        for need in product_needs:
            in_stock = None
            if kept and product.presence_only:
                in_stock = None
            elif kept and need.amount is not None and units.same(need.unit, product.stock_unit):
                in_stock = min(left, need.amount)
                left = limited(left - in_stock)
            rest = None if need.amount is None else limited(need.amount - (in_stock or 0))
            listed_amount = Fraction(0)
            listed_some = False
            for item in on_list:
                if list_left[item.id] is None or need.amount is None:
                    listed_some = listed_some or (item.amount is None or need.amount is None)
                    continue
                if rest is None or rest <= 0:
                    break
                there = units.convert(product, list_left[item.id], item.unit, need.unit)
                if there is None or there <= 0:
                    continue
                taken = min(there, rest)
                listed_amount += taken
                rest = limited(rest - taken)
                back = units.convert(product, taken, need.unit, item.unit)
                list_left[item.id] = limited(list_left[item.id] - back) if back is not None else Fraction(0)
            if need.amount is None:
                covered = (kept and holding.present) or listed_some
                to_buy = None
            else:
                to_buy = rest
                covered = to_buy <= 0
            if kept and product.presence_only:
                covered = holding.present or bool(on_list)
                to_buy = None
            lines.append(
                {
                    "product": {"id": product.id, "name": product.name},
                    "unit": unit_read(need.unit),
                    "needed": need.amount,
                    "in_stock": in_stock,
                    "stock_known": kept,
                    "stock_state": _need_state(need, holding if kept else None, in_stock),
                    "on_list": listed_amount or None,
                    "listed": bool(listed_amount) or listed_some,
                    "to_buy": None if to_buy is None else max(to_buy, Fraction(0)),
                    "covered": covered,
                    "recipes": need.recipes,
                    "entry_ids": need.entry_ids,
                }
            )
    lines.sort(key=lambda line: (line["covered"], line["product"]["name"].casefold()))
    cooked = recipe_service._cooked(ctx)
    recipes.update(_recipes(ctx, {entry.recipe_id for entry in planned if entry.recipe_id} - recipes.keys()))
    entries = [{**entry_read(entry, None, recipes, cooked), "included": entry.id in wanted} for entry in planned]
    return {"start": start, "end": end, "entries": entries, "lines": lines}


def to_shopping(ctx: GroupContext, lines: list[dict], entry_ids: list[int], key: str | None = None) -> dict:
    """Put the chosen lines on the shopping list and note the entries as shopped for."""
    if (earlier := idempotency.previous(ctx, key, "plan-shopping")) is not None:
        return {"added": earlier, "replayed": True}
    for line in lines:
        product = get_product(ctx, line["product_id"])
        unit = stock_service._get_unit(ctx, line.get("unit_id"))
        recipe = None
        if line.get("recipe_id") is not None:
            recipe = recipe_service.get_recipe(ctx, line["recipe_id"])
        shopping_service.add_line(ctx, product, line.get("amount"), unit, recipe=recipe)
    for entry_id in entry_ids:
        get_entry(ctx, entry_id).shopped_at = utcnow()
    ctx.db.flush()
    return {"added": idempotency.commit(ctx, key, "plan-shopping", len(lines)), "replayed": False}


# ---------- The day at a glance (for other apps) ----------


def _plain(amount: Fraction | None) -> str | None:
    """1.5 rather than 3/2 where it is a decimal; a third stays 1/3."""
    if amount is None:
        return None
    denominator = amount.denominator
    while denominator % 2 == 0:
        denominator //= 2
    while denominator % 5 == 0:
        denominator //= 5
    if denominator != 1:
        return f"{amount.numerator}/{amount.denominator}"
    text = f"{float(amount):.6f}".rstrip("0").rstrip(".")
    return text


def _line(name: str, amount: Fraction | None, unit: Unit | None) -> str:
    unit_name = None
    if unit is not None:
        unit_name = unit.plural if unit.plural and amount is not None and amount != 1 else unit.name
    return " ".join(part for part in (_plain(amount), unit_name, name) if part)


def check_day(day: date | None, today: date) -> date:
    """The day asked of /today: today (the default) or tomorrow in the household's time zone."""
    if day is None:
        return today
    if day not in (today, today + timedelta(days=1)):
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "date_out_of_range",
            "Only today or tomorrow",
            today=today.isoformat(),
        )
    return day


def check_range(start: date | None, end: date | None, today: date) -> tuple[date, date]:
    """The asked days (both included): this week, Monday to Sunday, unless told otherwise."""
    start = start or monday(today)
    end = end or start + timedelta(days=6)
    if end < start:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "invalid_range", "The range ends before it starts")
    if (end - start).days >= MAX_RANGE_DAYS:
        raise AppError(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "range_too_long", "Range too long", max_days=MAX_RANGE_DAYS
        )
    return start, end


def daytimes(slots: list[MealSlot]) -> dict[int, str]:
    """When in the day each meal is, for the meals that tell: breakfast in the morning; of several
    main meals the first at midday and the others in the evening, a single one in the evening."""
    mains = [slot.id for slot in slots if slot.kind == MEAL_MAIN]
    found = {slot.id: "morning" for slot in slots if slot.kind == MEAL_BREAKFAST}
    for index, slot_id in enumerate(mains):
        found[slot_id] = "midday" if index == 0 and len(mains) > 1 else "evening"
    return found


def _meal(entry: PlanEntry, slots: dict[int, str], daytime: dict[int, str]) -> dict:
    """A meal for other apps."""
    return {
        "slot": slots.get(entry.slot_id),
        "daytime": daytime.get(entry.slot_id),
        "kind": entry.kind,
        "title": _title(entry),
        "recipe_id": entry.recipe_id,
        "servings": entry.servings,
        "amount": entry.amount,
        "unit": entry.unit.name if entry.unit is not None else None,
        "done": entry.done_at is not None,
    }


def days_summary(ctx: GroupContext, start: date, end: date, today: date) -> dict:
    """The meals of the asked days, in the order of the days, for other apps."""
    household_slots = list_slots(ctx)
    slots = {slot.id: slot.name for slot in household_slots}
    daytime = daytimes(household_slots)
    return {
        "today": today,
        "start": start,
        "end": end,
        "meals": [{"day": entry.day, **_meal(entry, slots, daytime)} for entry in _entries_between(ctx, start, end)],
    }


def today_summary(ctx: GroupContext, today: date) -> dict:
    """The meals of the asked day (today or tomorrow), the open shopping list, and what runs out on
    that day or the next (or did already)."""
    household_slots = list_slots(ctx)
    slots = {slot.id: slot.name for slot in household_slots}
    daytime = daytimes(household_slots)
    meals = [_meal(entry, slots, daytime) for entry in _entries_between(ctx, today, today)]
    items = ctx.db.scalars(
        shopping_service._query(ctx).where(ShoppingItem.checked.is_(False)).order_by(ShoppingItem.id)
    ).all()
    until = today + timedelta(days=1)
    expiring = [
        {
            "name": item["name"],
            "best_before": item["best_before"],
            "amount": item["amount"],
            "unit": item["unit"]["name"] if item["unit"] else None,
            "leftovers": item["leftovers"],
        }
        for item in stock_service.expiring(stock_service.holdings(ctx).values(), today)
        if item["best_before"] <= until
    ]
    return {
        "day": today,
        "meals": meals,
        "shopping": [
            {"id": item.id, "text": _line(item.product.name, item.amount, item.unit), "version": item.version}
            for item in items
        ],
        "expiring": expiring,
    }
