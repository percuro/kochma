"""Units, aisles and products of a household."""

from fastapi import APIRouter, Depends, status

from app.api.dependencies.group import require_member
from app.schemas.kitchen import (
    AisleOrder,
    AisleRead,
    AisleWrite,
    ProductMerge,
    ProductRead,
    ProductUpdate,
    UnitCreate,
    UnitListed,
    UnitMerge,
    UnitWrite,
    fields_of,
)
from app.services import catalog_service
from app.services.access import GroupContext

router = APIRouter()


@router.get("/units", response_model=list[UnitListed])
def list_units(ctx: GroupContext = Depends(require_member)):
    return catalog_service.list_units(ctx)


@router.post("/units", response_model=UnitListed, status_code=status.HTTP_201_CREATED)
def create_unit(data: UnitCreate, ctx: GroupContext = Depends(require_member)):
    return catalog_service.create_unit(ctx, fields_of(data))


@router.patch("/units/{unit_id}", response_model=UnitListed)
def update_unit(unit_id: int, data: UnitWrite, ctx: GroupContext = Depends(require_member)):
    return catalog_service.update_unit(ctx, unit_id, fields_of(data, sent_only=True))


@router.post("/units/{unit_id}/merge", response_model=UnitListed)
def merge_unit(unit_id: int, data: UnitMerge, ctx: GroupContext = Depends(require_member)):
    """Two names for the same counting unit: everything written in this one uses ``into`` afterwards."""
    return catalog_service.merge_unit(ctx, unit_id, data.into)


@router.delete("/units/{unit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_unit(unit_id: int, ctx: GroupContext = Depends(require_member)):
    catalog_service.delete_unit(ctx, unit_id)


@router.get("/aisles", response_model=list[AisleRead])
def list_aisles(ctx: GroupContext = Depends(require_member)):
    return catalog_service.list_aisles(ctx)


@router.post("/aisles", response_model=AisleRead, status_code=status.HTTP_201_CREATED)
def create_aisle(data: AisleWrite, ctx: GroupContext = Depends(require_member)):
    return catalog_service.create_aisle(ctx, data.name)


@router.put("/aisles/order", response_model=list[AisleRead])
def order_aisles(data: AisleOrder, ctx: GroupContext = Depends(require_member)):
    """The order in which the shop is walked through: all aisle ids, first to last."""
    return catalog_service.order_aisles(ctx, data.ids)


@router.patch("/aisles/{aisle_id}", response_model=AisleRead)
def rename_aisle(aisle_id: int, data: AisleWrite, ctx: GroupContext = Depends(require_member)):
    return catalog_service.rename_aisle(ctx, aisle_id, data.name)


@router.delete("/aisles/{aisle_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_aisle(aisle_id: int, ctx: GroupContext = Depends(require_member)):
    catalog_service.delete_aisle(ctx, aisle_id)


@router.get("/products", response_model=list[ProductRead])
def list_products(ctx: GroupContext = Depends(require_member)):
    return catalog_service.list_products(ctx)


@router.patch("/products/{product_id}", response_model=ProductRead)
def update_product(product_id: int, data: ProductUpdate, ctx: GroupContext = Depends(require_member)):
    return catalog_service.update_product(ctx, product_id, fields_of(data, sent_only=True))


@router.post("/products/{product_id}/merge", response_model=ProductRead)
def merge_product(product_id: int, data: ProductMerge, ctx: GroupContext = Depends(require_member)):
    """Two names for the same thing: everything that used this product uses ``into`` afterwards."""
    return catalog_service.merge_product(ctx, product_id, data.into)


@router.delete("/products/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(product_id: int, ctx: GroupContext = Depends(require_member)):
    catalog_service.delete_product(ctx, product_id)
