"""The picture of a product, for the pantry's tiles.

In this order: a photo the household took, an emoji it chose, the emoji of the food the product's
name is (app/data/food_emoji.tsv, by way of the names of app.services.nutrition_data: whole names
in the singular or the plural, never parts of words). A product with none of them shows its first
letter. Nothing is loaded from anywhere.
"""

from functools import lru_cache

from fastapi import status

from app.errors import AppError
from app.models.product import Product
from app.services import nutrition_data, photo_store
from app.services.access import GroupContext
from app.services.photo_image import InvalidImage, normalise

# What a household kept from a meal
LEFTOVERS = "🍲"
MAX_EMOJI = 16
# Joins emoji into one (a family, a flag of a region) and asks for the coloured form
_JOINERS = frozenset({0x200D, 0xFE0F, 0x20E3})
# The blocks of Unicode emoji are in: arrows and technical signs, shapes and dingbats, the pictographs
_SYMBOLS = (
    (0x2190, 0x21FF),
    (0x2300, 0x23FF),
    (0x25A0, 0x27BF),
    (0x2900, 0x297F),
    (0x2B00, 0x2BFF),
    (0x1F000, 0x1FAFF),
)


@lru_cache
def _by_food() -> dict[str, str]:
    """First name of a line of the names list -> its emoji."""
    found: dict[str, str] = {}
    for line in (nutrition_data.DATA / "food_emoji.tsv").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        emoji, _, names = line.partition("\t")
        for name in names.split(";"):
            found[name.strip()] = emoji.strip()
    return found


def _is_symbol(code: int) -> bool:
    return any(first <= code <= last for first, last in _SYMBOLS)


def is_emoji(text: str) -> bool:
    """One or a few pictures and nothing that could be read as text or markup: only symbols of the
    blocks emoji come from, and what joins them."""
    if not text or len(text) > MAX_EMOJI:
        return False
    codes = [ord(char) for char in text]
    return all(code in _JOINERS or _is_symbol(code) for code in codes) and any(_is_symbol(code) for code in codes)


def of_name(product: Product) -> str | None:
    """The emoji of the food the product's name is; None when the name is no sure one or has none."""
    if product.leftover_recipe_id is not None:
        return LEFTOVERS
    entry = nutrition_data.known(product.name)
    return _by_food().get(entry.name) if entry is not None else None


def read(product: Product) -> dict:
    return {
        "emoji": product.emoji or of_name(product),
        # The household chose the emoji; otherwise it follows the name
        "chosen": product.emoji is not None,
        "photo": product.photo,
    }


def _answer(ctx: GroupContext, product: Product) -> dict:
    from app.services import stock_service

    ctx.db.commit()
    return stock_service.product_stock(ctx, product.id)


def set_emoji(ctx: GroupContext, product_id: int, emoji: str | None) -> dict:
    """The emoji the household wants for the product; None: the one of its name again."""
    from app.services import stock_service

    product = stock_service.get_product(ctx, product_id)
    if emoji is not None and not is_emoji(emoji):
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "emoji_invalid", "This is not an emoji")
    product.emoji = emoji
    return _answer(ctx, product)


def set_photo(ctx: GroupContext, product_id: int, data: bytes) -> dict:
    """The household's own photo of the product, in place of an earlier one."""
    from app.services import stock_service

    product = stock_service.get_product(ctx, product_id)
    try:
        image, small, _, _ = normalise(data)
    except InvalidImage:
        raise AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "photo_invalid", "This is not a usable photo") from None
    file = photo_store.save(ctx.group.id, image, small)
    try:
        forget_photo(ctx, product)
        product.photo = file
        return _answer(ctx, product)
    except BaseException:
        ctx.db.rollback()
        photo_store.remove(ctx.group.id, file)
        raise


def remove_photo(ctx: GroupContext, product_id: int) -> dict:
    from app.services import stock_service

    product = stock_service.get_product(ctx, product_id)
    forget_photo(ctx, product)
    return _answer(ctx, product)


def forget_photo(ctx: GroupContext, product: Product) -> None:
    """Without its photo; the file goes once the change is saved."""
    if product.photo is not None:
        photo_store.remove_after_commit(ctx.db, [(product.group_id, product.photo)])
        product.photo = None


def hand_over(ctx: GroupContext, product: Product, into: Product) -> None:
    """Two products become one: the one that stays keeps its picture, or takes the other's."""
    if into.emoji is None:
        into.emoji = product.emoji
    if into.photo is None:
        into.photo, product.photo = product.photo, None
    forget_photo(ctx, product)
