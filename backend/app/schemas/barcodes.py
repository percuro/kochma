from pydantic import BaseModel, Field, model_validator

from app.schemas.kitchen import ProductRef, UnitRead
from app.services.quantity import Amount


class BarcodeRead(BaseModel):
    """A code the household knows: which product, and what one pack holds."""

    code: str
    product: ProductRef
    amount: Amount | None
    unit: UnitRead | None


class BarcodeSuggestion(BaseModel):
    """What Open Food Facts calls the product; ``product``: one of the household with that name."""

    name: str
    brand: str | None
    # "500 g"
    pack: str | None
    product: ProductRef | None


class BarcodeLookup(BaseModel):
    code: str
    known: bool
    product: ProductRef | None
    amount: Amount | None
    unit: UnitRead | None
    suggestion: BarcodeSuggestion | None
    # Why there is no suggestion: off, not_found, failed, limited; None when known or found
    lookup: str | None


class BarcodeWrite(BaseModel):
    """An existing product, or a new one by name; what one pack holds, as typed ("250 g", "6")."""

    product_id: int | None = None
    name: str | None = Field(default=None, min_length=1, max_length=120)
    pack: str | None = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def _one_product(self):
        if (self.product_id is None) == (self.name is None or not self.name.strip()):
            raise ValueError("either product_id or name")
        return self
