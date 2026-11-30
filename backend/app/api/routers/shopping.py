"""The shopping list of a household."""

from fastapi import APIRouter, Depends, Response, status

from app.api.dependencies.group import require_member
from app.schemas.kitchen import Cleared, ShoppingItemCreate, ShoppingItemRead, ShoppingItemUpdate, ShoppingList
from app.services import shopping_service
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


@router.post("/shopping/clear-checked", response_model=Cleared)
def clear_checked(ctx: GroupContext = Depends(require_member)):
    return {"removed": shopping_service.clear_checked(ctx)}


@router.patch("/shopping/{item_id}", response_model=ShoppingItemRead)
def update_item(item_id: int, data: ShoppingItemUpdate, ctx: GroupContext = Depends(require_member)):
    return shopping_service.update_item(ctx, item_id, data.checked, data.text, data.version)


@router.delete("/shopping/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(item_id: int, ctx: GroupContext = Depends(require_member)):
    shopping_service.delete_item(ctx, item_id)
