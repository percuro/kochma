"""Who eats with a household, what they avoid, and the food groups of products."""

from fastapi import APIRouter, Depends, status

from app.api.dependencies.group import require_member
from app.schemas.tastes import DislikesWrite, EaterRead, FoodGroupRead, PersonWrite, ProductGroupsWrite
from app.services import catalog_service, food_groups, taste_service
from app.services.access import GroupContext

router = APIRouter()


@router.get("/food-groups", response_model=list[FoodGroupRead])
def list_food_groups(ctx: GroupContext = Depends(require_member)):
    return food_groups.catalog(ctx.group.language)


@router.get("/eaters", response_model=list[EaterRead])
def list_eaters(ctx: GroupContext = Depends(require_member)):
    """Everyone the household cooks for: its members and people without a login."""
    return taste_service.list_eaters(ctx)


@router.post("/eaters", response_model=EaterRead, status_code=status.HTTP_201_CREATED)
def create_person(data: PersonWrite, ctx: GroupContext = Depends(require_member)):
    """Someone who eats with the household without a login of their own (a child)."""
    return taste_service.create_person(ctx, data.name)


@router.patch("/eaters/{eater_id}", response_model=EaterRead)
def rename_person(eater_id: int, data: PersonWrite, ctx: GroupContext = Depends(require_member)):
    return taste_service.rename_person(ctx, eater_id, data.name)


@router.delete("/eaters/{eater_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_person(eater_id: int, ctx: GroupContext = Depends(require_member)):
    taste_service.delete_person(ctx, eater_id)


@router.put("/eaters/{eater_id}/dislikes", response_model=EaterRead)
def set_dislikes(eater_id: int, data: DislikesWrite, ctx: GroupContext = Depends(require_member)):
    """Everything the person avoids, all at once."""
    return taste_service.set_dislikes(ctx, eater_id, [item.model_dump() for item in data.items])


@router.put("/products/{product_id}/food-groups", response_model=list[str])
def set_product_groups(product_id: int, data: ProductGroupsWrite, ctx: GroupContext = Depends(require_member)):
    product = catalog_service.get_product(ctx, product_id)
    if data.food_groups is None:
        groups = taste_service.reset_product_groups(ctx, product)
    else:
        groups = taste_service.set_product_groups(ctx, product, data.food_groups)
    ctx.db.commit()
    return groups
