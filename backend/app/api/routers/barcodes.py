"""Barcodes of a household: scan a pack, know the product and how much it holds."""

from fastapi import APIRouter, Depends, Path, status

from app.api.dependencies.group import require_member
from app.schemas.barcodes import BarcodeLookup, BarcodeRead, BarcodeWrite
from app.services import barcode_service
from app.services.access import GroupContext

router = APIRouter()

Code = Path(min_length=6, max_length=20, pattern=r"^[0-9 ]+$")


@router.get("/barcodes", response_model=list[BarcodeRead])
def list_codes(ctx: GroupContext = Depends(require_member)):
    return barcode_service.list_codes(ctx)


@router.get("/barcodes/{code}", response_model=BarcodeLookup)
def lookup(code: str = Code, ctx: GroupContext = Depends(require_member)):
    return barcode_service.lookup(ctx, code)


@router.put("/barcodes/{code}", response_model=BarcodeRead)
def save(data: BarcodeWrite, code: str = Code, ctx: GroupContext = Depends(require_member)):
    return barcode_service.save(ctx, code, data.product_id, data.name, data.pack)


@router.delete("/barcodes/{code}", status_code=status.HTTP_204_NO_CONTENT)
def delete(code: str = Code, ctx: GroupContext = Depends(require_member)):
    barcode_service.delete(ctx, code)
