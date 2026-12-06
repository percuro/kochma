"""The pantry of a household: storage places, what is there, bookings, the journal."""

from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status

from app.api.dependencies.clock import get_group_today
from app.api.dependencies.demo import NOT_IN_DEMO
from app.api.dependencies.group import require_member
from app.api.routers.recipes import photo_body
from app.schemas.cost import PriceWrite
from app.schemas.kitchen import fields_of
from app.schemas.pantry import (
    Booked,
    Consume,
    Count,
    EntryUpdate,
    Journal,
    LocationOrder,
    LocationRead,
    LocationUpdate,
    LocationWrite,
    OwnUnits,
    Pantry,
    PantryProduct,
    PictureWrite,
    Purchase,
    PurchasedRead,
    PutAwayRequest,
    ToPutAway,
)
from app.services import product_picture, stock_service
from app.services.access import GroupContext
from app.services.idempotency import idempotency_key

router = APIRouter()


def _replayed(result: dict, response: Response) -> dict:
    if result.get("replayed"):
        response.headers["Idempotent-Replayed"] = "true"
    return result


@router.get("/pantry", response_model=Pantry)
def read_pantry(ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)):
    return stock_service.pantry(ctx, today)


@router.get("/pantry/products/{product_id}", response_model=PantryProduct)
def read_product_stock(product_id: int, ctx: GroupContext = Depends(require_member)):
    return stock_service.product_stock(ctx, product_id)


@router.post("/pantry/purchase", response_model=PurchasedRead)
def purchase(
    data: Purchase,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
    key: str | None = Depends(idempotency_key),
):
    """Book something in. A unit the product cannot be converted from yet gives 422 unit_unknown;
    send the answer as ``per_unit`` (one of that unit is this much of the stock unit)."""
    fields = {k: v for k, v in fields_of(data).items() if k not in ("text", "product_id")}
    result = stock_service.purchase(ctx, today, text=data.text, product_id=data.product_id, key=key, **fields)
    return _replayed(result, response)


@router.post("/pantry/consume", response_model=Booked)
def consume(
    data: Consume,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    key: str | None = Depends(idempotency_key),
):
    """Take out an amount (oldest first), one entry, or everything. Never below zero: what was
    missing is in ``short``."""
    return _replayed(stock_service.consume(ctx, key=key, **fields_of(data)), response)


@router.patch("/pantry/entries/{entry_id}", response_model=Booked)
def update_entry(
    entry_id: int,
    data: EntryUpdate,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
    key: str | None = Depends(idempotency_key),
):
    """Move an entry, change its date, mark it opened."""
    result = stock_service.update_entry(ctx, entry_id, fields_of(data, sent_only=True), today, key)
    return _replayed(result, response)


@router.post("/pantry/count", response_model=Booked)
def count(
    data: Count,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
    key: str | None = Depends(idempotency_key),
):
    """Stocktaking. Refused with 409 changed_elsewhere when the product was booked since ``version``."""
    return _replayed(stock_service.count(ctx, today=today, key=key, **fields_of(data)), response)


@router.get("/pantry/put-away", response_model=ToPutAway)
def to_put_away(ctx: GroupContext = Depends(require_member)):
    """Ticked lines of the shopping list that can go into the pantry."""
    return {"item_ids": stock_service.to_put_away(ctx)}


@router.post("/pantry/put-away", response_model=Booked)
def put_away(
    data: PutAwayRequest,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
    key: str | None = Depends(idempotency_key),
):
    """Ticked lines of the shopping list go into the pantry, as one batch."""
    lines = [
        stock_service.Stocked(use_line="amount" not in line.model_fields_set, **fields_of(line)) for line in data.lines
    ]
    return _replayed(stock_service.from_shopping(ctx, today, lines, key), response)


@router.get("/pantry/log", response_model=Journal)
def read_journal(
    ctx: GroupContext = Depends(require_member),
    product_id: int | None = None,
    before: int | None = None,
    limit: int = Query(default=50, ge=1, le=200),
):
    return stock_service.journal(ctx, product_id, before, limit)


@router.post("/pantry/log/{batch}/undo", response_model=Booked)
def undo(batch: int, ctx: GroupContext = Depends(require_member)):
    """Undo a batch; a second time does nothing."""
    return stock_service.undo(ctx, batch)


@router.put("/products/{product_id}/units", response_model=PantryProduct)
def set_units(product_id: int, data: OwnUnits, ctx: GroupContext = Depends(require_member)):
    """The product's own units, all of them: what one of each is in the stock unit."""
    return stock_service.set_units(ctx, product_id, [(own.unit_id, own.amount) for own in data.units])


@router.put("/products/{product_id}/price", response_model=PantryProduct)
def set_price(product_id: int, data: PriceWrite, ctx: GroupContext = Depends(require_member)):
    """What the product costs, said by the household; putting a purchase away with its price replaces it."""
    return stock_service.set_price(ctx, product_id, data.price_cents, data.amount, data.unit_id, data.per_unit)


@router.put("/products/{product_id}/picture", response_model=PantryProduct)
def set_picture(product_id: int, data: PictureWrite, ctx: GroupContext = Depends(require_member)):
    """The emoji that stands for the product in the pantry; without one, the emoji of its name again."""
    return product_picture.set_emoji(ctx, product_id, data.emoji)


@router.put("/products/{product_id}/photo", response_model=PantryProduct, dependencies=NOT_IN_DEMO)
def set_photo(product_id: int, ctx: GroupContext = Depends(require_member), data: bytes = Depends(photo_body)):
    """The household's own photo of the product (body: the image itself); it replaces an earlier one
    and is shown through …/photos/{file} like a recipe's."""
    return product_picture.set_photo(ctx, product_id, data)


@router.delete("/products/{product_id}/photo", response_model=PantryProduct)
def remove_photo(product_id: int, ctx: GroupContext = Depends(require_member)):
    return product_picture.remove_photo(ctx, product_id)


# ---------- Storage places ----------


@router.get("/locations", response_model=list[LocationRead])
def list_locations(ctx: GroupContext = Depends(require_member)):
    return [stock_service.location_read(location) for location in stock_service.list_locations(ctx)]


@router.post("/locations", response_model=LocationRead, status_code=status.HTTP_201_CREATED)
def create_location(data: LocationWrite, ctx: GroupContext = Depends(require_member)):
    return stock_service.create_location(ctx, data.name, data.frozen)


@router.put("/locations/order", response_model=list[LocationRead])
def order_locations(data: LocationOrder, ctx: GroupContext = Depends(require_member)):
    return stock_service.order_locations(ctx, data.ids)


@router.patch("/locations/{location_id}", response_model=LocationRead)
def update_location(location_id: int, data: LocationUpdate, ctx: GroupContext = Depends(require_member)):
    return stock_service.update_location(ctx, location_id, fields_of(data, sent_only=True))


@router.delete("/locations/{location_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_location(location_id: int, ctx: GroupContext = Depends(require_member)):
    """What was kept there stays in the pantry, without a place."""
    stock_service.delete_location(ctx, location_id)
