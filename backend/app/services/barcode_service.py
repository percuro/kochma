"""Barcodes: which product of the household a pack is, and how much one pack holds.

A household teaches the app a code once ("this is butter, 250 g"); from then on scanning it
books the pack in. An unknown code is looked up at Open Food Facts when the operator allows it
(BARCODE_LOOKUP): only the number is sent, by the server, and nothing of the answer is kept
except what the household confirms.
"""

import json
import logging
from fractions import Fraction

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app import __version__
from app.config import APP_NAME, barcode_lookup_enabled, get_barcode_lookup_url
from app.errors import AppError
from app.models.product import Product, ProductCode
from app.services import safe_fetch
from app.services.access import GroupContext
from app.services.catalog_service import Kitchen, get_product, unit_read
from app.services.ingredient_parser import clean
from app.services.login_rate_limiter import LoginRateLimiter
from app.services.quantity import limited

logger = logging.getLogger(__name__)

LOOKUP_FIELDS = (
    "product_name,product_name_de,product_name_en,generic_name,brands,product_quantity,product_quantity_unit,quantity"
)
LOOKUP_MAX_BYTES = 200_000
# Lookups per household and hour; scanning a full shopping bag of new things stays far below
lookup_limiter = LoginRateLimiter("barcode_lookup", window_seconds=60 * 60, account_limit=120, ip_limit=10**9)


# ---------- Codes ----------


def _digits_valid(code: str) -> bool:
    """The GS1 check digit (EAN-8, EAN-13, UPC-A, GTIN-14)."""
    body, check = code[:-1], int(code[-1])
    total = sum(int(digit) * (3 if index % 2 == 0 else 1) for index, digit in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def _upc_e_to_a(code: str) -> str | None:
    """UPC-E (8 digits with number system and check digit) written out as UPC-A."""
    if code[0] not in "01":
        return None
    system, d, check = code[0], code[1:7], code[7]
    last = d[5]
    if last in "012":
        middle = f"{d[0]}{d[1]}{last}0000{d[2]}{d[3]}{d[4]}"
    elif last == "3":
        middle = f"{d[0]}{d[1]}{d[2]}00000{d[3]}{d[4]}"
    elif last == "4":
        middle = f"{d[0]}{d[1]}{d[2]}{d[3]}00000{d[4]}"
    else:
        middle = f"{d[0]}{d[1]}{d[2]}{d[3]}{d[4]}0000{last}"
    return f"{system}{middle}{check}"


def normalize(raw: str) -> str:
    """The code as it is kept: digits only; UPC-A and UPC-E as EAN-13 (as Open Food Facts keeps them)."""
    code = "".join(raw.split())
    if code.isdigit() and code.isascii():
        if len(code) == 12 and _digits_valid(code):
            return "0" + code
        if len(code) in (8, 13, 14) and _digits_valid(code):
            return code
        if len(code) == 8 and (upc := _upc_e_to_a(code)) is not None and _digits_valid(upc):
            return "0" + upc
    raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "barcode_invalid", "This is not a valid barcode")


def code_read(row: ProductCode) -> dict:
    return {
        "code": row.code,
        "product": {"id": row.product.id, "name": row.product.name},
        "amount": row.amount,
        "unit": unit_read(row.unit),
    }


def _query(ctx: GroupContext):
    return (
        select(ProductCode)
        .where(ProductCode.group_id == ctx.group.id)
        .options(selectinload(ProductCode.product), selectinload(ProductCode.unit))
    )


def list_codes(ctx: GroupContext) -> list[dict]:
    return [code_read(row) for row in ctx.db.scalars(_query(ctx).order_by(ProductCode.id))]


def _find(ctx: GroupContext, code: str) -> ProductCode | None:
    return ctx.db.scalar(_query(ctx).where(ProductCode.code == code))


# ---------- Open Food Facts ----------


def _pack_text(product: dict) -> str | None:
    """ "500 g" from the normalized quantity Open Food Facts gives."""
    amount = str(product.get("product_quantity") or "").strip().replace(",", ".")
    unit = str(product.get("product_quantity_unit") or "").strip()
    try:
        value = Fraction(amount)
    except (ValueError, ZeroDivisionError):
        return None
    if value <= 0 or value > 100_000 or unit not in ("g", "kg", "ml", "l", "cl"):
        return None
    shown = f"{value.numerator}" if value.denominator == 1 else f"{float(value):g}"
    return f"{shown} {unit}"


def _ask(code: str) -> dict | None:
    """What Open Food Facts knows of the code; None when it does not know it.
    Raises AppError when it cannot be asked."""
    url = f"{get_barcode_lookup_url()}/api/v2/product/{code}.json?fields={LOOKUP_FIELDS}"
    fetched = safe_fetch.fetch(
        url,
        max_bytes=LOOKUP_MAX_BYTES,
        accept="application/json",
        user_agent=f"{APP_NAME}/{__version__} (self-hosted)",
        # Open Food Facts answers a code it does not know with 404 and {"status": 0}
        statuses=(200, 404),
    )
    if fetched.status == 404:
        return None
    data = json.loads(fetched.body)
    if data.get("status") != 1 or not isinstance(data.get("product"), dict):
        return None
    return data["product"]


def lookup(ctx: GroupContext, code: str) -> dict:
    """What a code is: known to the household, or a suggestion from Open Food Facts."""
    code = normalize(code)
    if (row := _find(ctx, code)) is not None:
        return {**code_read(row), "known": True, "suggestion": None, "lookup": None}
    result = {"code": code, "product": None, "amount": None, "unit": None, "known": False, "suggestion": None}
    if not barcode_lookup_enabled():
        return {**result, "lookup": "off"}
    key = str(ctx.group.id)
    try:
        lookup_limiter.check(key, "-")
    except AppError:
        return {**result, "lookup": "limited"}
    lookup_limiter.record_failure(key, "-")  # counts every lookup
    try:
        found = _ask(code)
    except (AppError, ValueError) as error:
        logger.info("barcode lookup failed: %s", error)
        return {**result, "lookup": "failed"}
    if found is None:
        return {**result, "lookup": "not_found"}
    language = ctx.group.language
    name = clean(
        str(found.get(f"product_name_{language}") or found.get("product_name") or found.get("generic_name") or "")
    )[:120]
    brand = clean(str(found.get("brands") or "").split(",")[0])[:60] or None
    if not name:
        return {**result, "lookup": "not_found"}
    own = Kitchen(ctx).existing_product(name)
    suggestion = {
        "name": name,
        "brand": brand,
        "pack": _pack_text(found),
        "product": {"id": own.id, "name": own.name} if own is not None else None,
    }
    return {**result, "suggestion": suggestion, "lookup": "found"}


# ---------- Teaching a code ----------


def save(ctx: GroupContext, code: str, product_id: int | None, name: str | None, pack: str | None) -> dict:
    """The code is this product (an existing one, or a new one by name), a pack holding ``pack`` ("250 g")."""
    code = normalize(code)
    kitchen = Kitchen(ctx)
    if product_id is not None:
        product = get_product(ctx, product_id)
    else:
        product = kitchen.product(name or "")
    if product.leftover_recipe_id is not None:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "not_a_product", "Leftovers have no barcode")
    amount, unit = None, None
    if pack and pack.strip():
        parsed = kitchen.parse(f"{pack.strip()} x")
        if parsed.amount is None or parsed.amount <= 0 or parsed.name != "x":
            raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "pack_invalid", "Write the pack as e.g. 250 g")
        amount, unit = limited(parsed.amount), kitchen.unit(parsed.unit)
    row = _find(ctx, code)
    if row is None:
        row = ProductCode(group_id=ctx.group.id, code=code)
        ctx.db.add(row)
    row.product = product
    row.amount = amount
    row.unit = unit
    ctx.db.commit()
    return code_read(row)


def delete(ctx: GroupContext, code: str) -> None:
    row = _find(ctx, normalize(code))
    if row is None:
        raise AppError(status.HTTP_404_NOT_FOUND, "barcode_not_found", "This barcode is not known here")
    ctx.db.delete(row)
    ctx.db.commit()


def move_codes(ctx: GroupContext, product: Product, into: Product) -> None:
    """A merged product's codes go to the product it was merged into."""
    for row in ctx.db.scalars(select(ProductCode).where(ProductCode.product_id == product.id)):
        row.product_id = into.id


def forget_codes(ctx: GroupContext, product: Product) -> None:
    for row in ctx.db.scalars(select(ProductCode).where(ProductCode.product_id == product.id)):
        ctx.db.delete(row)
