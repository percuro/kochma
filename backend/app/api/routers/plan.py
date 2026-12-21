"""The meal plan of a household: meals, the week, "what can I cook?", shopping for the plan."""

from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.dependencies.clock import get_group_today
from app.api.dependencies.demo import NOT_IN_DEMO
from app.api.dependencies.group import require_member
from app.schemas.kitchen import fields_of
from app.schemas.plan import (
    Days,
    DoneWrite,
    EntryDone,
    EntryRead,
    EntryUpdate,
    EntryWrite,
    PlanShoppingAdded,
    PlanToShopping,
    PrepWrite,
    Proposal,
    ProposalWrite,
    RepeatWrite,
    ShoppingPreview,
    ShoppingRange,
    SlotOrder,
    SlotRead,
    SlotUpdate,
    SlotWrite,
    SuggestionRead,
    Today,
    Week,
    WishRead,
    WishWrite,
)
from app.services import calendar_service, plan_ai, plan_service
from app.services.access import GroupContext
from app.services.idempotency import idempotency_key

router = APIRouter()


@router.get("/today", response_model=Today)
def read_today(
    day: date | None = Query(default=None, alias="date", description="Today (default) or tomorrow"),
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    """Today's meals, the open shopping list and what runs out today or tomorrow, in one small answer
    for other apps (a sensor in Home Assistant). With ?date= the same for tomorrow. Readable with a
    key for other apps (scope "read")."""
    return plan_service.today_summary(ctx, plan_service.check_day(day, today))


@router.get("/days", response_model=Days)
def read_days(
    start: date | None = Query(default=None, alias="from", description="Monday of this week by default"),
    end: date | None = Query(default=None, alias="to", description="Included; six days after `from` by default"),
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    """The planned meals of several days (at most 62), past ones too, for other apps. Readable with a
    key for other apps (scope "read")."""
    start, end = plan_service.check_range(start, end, today)
    return plan_service.days_summary(ctx, start, end, today)


@router.get(
    "/plan.ics",
    response_class=Response,
    responses={200: {"content": {"text/calendar": {}}, "description": "The plan as an iCalendar feed"}},
)
def read_calendar(ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)):
    """The meal plan as a calendar to subscribe to: every meal an all-day event, two weeks back to
    eight weeks ahead. With a key of the scope "calendar", which a calendar app may also send as ?key=."""
    return Response(
        calendar_service.feed(ctx, today),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'inline; filename="plan.ics"', "Cache-Control": "private, max-age=300"},
    )


@router.get("/plan", response_model=Week)
def read_week(
    week: date | None = Query(default=None, description="Any day of the week; left out, this week"),
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    return plan_service.week(ctx, week or today, today)


@router.post("/plan/entries", response_model=EntryRead, status_code=status.HTTP_201_CREATED)
def create_entry(
    data: EntryWrite,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    key: str | None = Depends(idempotency_key),
):
    entry, replayed = plan_service.create_entry(ctx, fields_of(data), key)
    if replayed:
        response.headers["Idempotent-Replayed"] = "true"
    return entry


@router.patch("/plan/entries/{plan_entry_id}", response_model=EntryRead)
def update_entry(plan_entry_id: int, data: EntryUpdate, ctx: GroupContext = Depends(require_member)):
    return plan_service.update_entry(ctx, plan_entry_id, fields_of(data, sent_only=True))


@router.delete("/plan/entries/{plan_entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(
    plan_entry_id: int,
    with_meals: bool = Query(default=True, description="A recipe cooked ahead takes the meals it was for along"),
    ctx: GroupContext = Depends(require_member),
):
    plan_service.delete_entry(ctx, plan_entry_id, with_meals)


@router.put("/plan/entries/{plan_entry_id}/prep", response_model=EntryRead)
def set_prep(plan_entry_id: int, data: PrepWrite, ctx: GroupContext = Depends(require_member)):
    """Cook a planned recipe ahead: its leftovers are planned for these meals, and ``freeze`` more
    portions go into the freezer. Replaces what was planned with it before."""
    return plan_service.set_prep(
        ctx, plan_entry_id, [meal.model_dump() for meal in data.meals], data.freeze, data.version
    )


@router.post("/plan/entries/{plan_entry_id}/done", response_model=EntryDone)
def mark_done(plan_entry_id: int, data: DoneWrite | None = None, ctx: GroupContext = Depends(require_member)):
    """Eaten (or not after all). Leftovers and things from the pantry marked eaten are taken out of the
    pantry; ``batch`` undoes that."""
    return plan_service.done(ctx, plan_entry_id, (data or DoneWrite()).done)


@router.get("/plan/suggestions", response_model=list[SuggestionRead])
def suggestions(
    servings: int | None = Query(default=None, ge=1, le=999),
    slot_id: int | None = Query(default=None, description="A meal: the recipes that suit it come first"),
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    """ "What can I cook?": every recipe, the ones the pantry covers best first."""
    return plan_service.suggestions(ctx, servings, today, slot_id)


@router.post("/plan/proposal", response_model=Proposal)
def propose(data: ProposalWrite, ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)):
    """ "Suggest a week": a recipe for every free meal of these days, with its reasons. Saves nothing."""
    return plan_service.propose(
        ctx,
        data.start,
        data.end,
        data.slot_ids,
        today,
        servings=data.servings,
        seed=data.seed,
        keep=[item.model_dump() for item in data.keep],
        skip=data.skip,
        prefer=data.prefer,
        avoid=data.avoid,
        cheap=data.cheap,
    )


@router.post("/plan/proposal/repeat", response_model=Proposal)
def repeat_week(data: RepeatWrite, ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)):
    """ "Repeat a week": the recipes of an earlier week on the same weekdays, where the meal is free. Saves nothing."""
    return plan_service.repeat(ctx, data.source, data.start, data.end, today)


@router.post("/plan/proposal/wish", response_model=WishRead, dependencies=NOT_IN_DEMO)
def read_wish(data: WishWrite, ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)):
    """A wish for the proposal in the person's own words, read by a model against the household's
    recipes: which of them it asks for (``prefer``) and speaks against (``avoid``), to send along
    with the proposal. Only on an instance with a key for the model; counts towards the household's
    daily limit."""
    return plan_ai.wish(ctx, data.text, today)


@router.post("/plan/shopping/preview", response_model=ShoppingPreview)
def shopping_preview(data: ShoppingRange, ctx: GroupContext = Depends(require_member)):
    """What the plan of these days needs, minus what is there and what is on the list already. Saves nothing."""
    return plan_service.shopping_preview(ctx, data.start, data.end, data.entry_ids)


@router.post("/plan/shopping", response_model=PlanShoppingAdded)
def to_shopping(
    data: PlanToShopping,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    key: str | None = Depends(idempotency_key),
):
    result = plan_service.to_shopping(ctx, [fields_of(line) for line in data.lines], data.entry_ids, key)
    if result.get("replayed"):
        response.headers["Idempotent-Replayed"] = "true"
    return result


# ---------- Meals ----------


@router.get("/meal-slots", response_model=list[SlotRead])
def list_slots(ctx: GroupContext = Depends(require_member)):
    return [plan_service.slot_read(slot) for slot in plan_service.list_slots(ctx)]


@router.post("/meal-slots", response_model=SlotRead, status_code=status.HTTP_201_CREATED)
def create_slot(data: SlotWrite, ctx: GroupContext = Depends(require_member)):
    return plan_service.create_slot(ctx, data.name, data.kind)


@router.put("/meal-slots/order", response_model=list[SlotRead])
def order_slots(data: SlotOrder, ctx: GroupContext = Depends(require_member)):
    return plan_service.order_slots(ctx, data.ids)


@router.patch("/meal-slots/{slot_id}", response_model=SlotRead)
def update_slot(slot_id: int, data: SlotUpdate, ctx: GroupContext = Depends(require_member)):
    """Rename a meal or say what it is."""
    return plan_service.update_slot(ctx, slot_id, fields_of(data, sent_only=True))


@router.delete("/meal-slots/{slot_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_slot(slot_id: int, ctx: GroupContext = Depends(require_member)):
    """What was planned for that meal stays on its day, without a meal."""
    plan_service.delete_slot(ctx, slot_id)
