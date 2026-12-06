"""The shopping list of a household."""

from datetime import date

from fastapi import APIRouter, Depends, Response, status

from app.api.dependencies.clock import get_group_today
from app.api.dependencies.group import require_member
from app.schemas.cost import ListCost
from app.schemas.kitchen import Cleared, ShoppingItemCreate, ShoppingItemRead, ShoppingItemUpdate, ShoppingList
from app.schemas.shops import StapleCreate, StapleRead, StapleUpdate, StoreAisles, StoreRead, StoreWrite
from app.services import cost_service, shopping_service, staple_service, store_service
from app.services.access import GroupContext
from app.services.idempotency import idempotency_key

router = APIRouter()


@router.get("/shopping", response_model=ShoppingList)
def read_list(ctx: GroupContext = Depends(require_member)):
    return shopping_service.list_items(ctx)


@router.post("/shopping", response_model=ShoppingItemRead, status_code=status.HTTP_201_CREATED)
def add_item(
    data: ShoppingItemCreate,
    response: Response,
    ctx: GroupContext = Depends(require_member),
    key: str | None = Depends(idempotency_key),
):
    """Add a line as it is typed ("2 l milk"). The same product with an amount that adds up joins its line."""
    item, replayed = shopping_service.add_text(ctx, data.text, key)
    if replayed:
        response.status_code = status.HTTP_200_OK
        response.headers["Idempotent-Replayed"] = "true"
    return item


@router.get("/shopping/cost", response_model=ListCost)
def read_cost(ctx: GroupContext = Depends(require_member)):
    """What the open lines will cost, by the last price of each product; the browser adds them up."""
    return cost_service.of_list(ctx)


@router.post("/shopping/clear-checked", response_model=Cleared)
def clear_checked(ctx: GroupContext = Depends(require_member)):
    return {"removed": shopping_service.clear_checked(ctx)}


@router.patch("/shopping/{item_id}", response_model=ShoppingItemRead)
def update_item(item_id: int, data: ShoppingItemUpdate, ctx: GroupContext = Depends(require_member)):
    return shopping_service.update_item(ctx, item_id, data.checked, data.text, data.version)


@router.delete("/shopping/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(item_id: int, ctx: GroupContext = Depends(require_member)):
    shopping_service.delete_item(ctx, item_id)


# ---------- Stores ----------


@router.get("/stores", response_model=list[StoreRead])
def list_stores(ctx: GroupContext = Depends(require_member)):
    """The shops of the household, each with every aisle in its own order."""
    return store_service.list_stores(ctx)


@router.post("/stores", response_model=StoreRead, status_code=status.HTTP_201_CREATED)
def create_store(data: StoreWrite, ctx: GroupContext = Depends(require_member)):
    return store_service.create_store(ctx, data.name)


@router.patch("/stores/{store_id}", response_model=StoreRead)
def rename_store(store_id: int, data: StoreWrite, ctx: GroupContext = Depends(require_member)):
    return store_service.rename_store(ctx, store_id, data.name)


@router.put("/stores/{store_id}/aisles", response_model=StoreRead)
def order_store(store_id: int, data: StoreAisles, ctx: GroupContext = Depends(require_member)):
    """The way through this store: all aisles in order, each with whether the store has it."""
    return store_service.set_aisles(ctx, store_id, [(item.aisle_id, item.hidden) for item in data.aisles])


@router.delete("/stores/{store_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_store(store_id: int, ctx: GroupContext = Depends(require_member)):
    store_service.delete_store(ctx, store_id)


# ---------- Bought regularly ----------


@router.get("/staples", response_model=list[StapleRead])
def list_staples(ctx: GroupContext = Depends(require_member)):
    """What goes on the list by itself, and when next."""
    return staple_service.list_staples(ctx)


@router.post("/staples", response_model=StapleRead)
def save_staple(
    data: StapleCreate, ctx: GroupContext = Depends(require_member), today: date = Depends(get_group_today)
):
    """Buy a product regularly from now on; one that is already takes the new amount and interval."""
    return staple_service.save(ctx, today, data.every_days, data.text, data.item_id)


@router.patch("/staples/{staple_id}", response_model=StapleRead)
def update_staple(
    staple_id: int,
    data: StapleUpdate,
    ctx: GroupContext = Depends(require_member),
    today: date = Depends(get_group_today),
):
    return staple_service.update(ctx, staple_id, today, data.every_days, data.paused)


@router.delete("/staples/{staple_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_staple(staple_id: int, ctx: GroupContext = Depends(require_member)):
    staple_service.delete(ctx, staple_id)
