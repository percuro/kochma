from datetime import date, datetime
from fractions import Fraction

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.db.types import Quantity
from app.models.product import Location, Product

# What a line of the journal records
PURCHASE = "purchase"
CONSUME = "consume"
SPOILED = "spoiled"
CORRECT = "correct"
MOVE = "move"
OPEN = "open"
KINDS = (PURCHASE, CONSUME, SPOILED, CORRECT, MOVE, OPEN)


class StockEntry(Base):
    """One lot of a product in the pantry: what was bought together, with its own best-before date.

    The amount is in the product's stock unit. A product that is only "there or not" (salt) has
    an entry without an amount while it is there.
    """

    __tablename__ = "stock_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id", ondelete="SET NULL"), nullable=True)
    amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    best_before: Mapped[date | None] = mapped_column(Date, nullable=True)
    opened_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    frozen_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    # The amount it was bought with: what the gauge compares to when there is no minimum
    bought_amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    product: Mapped[Product] = relationship()
    location: Mapped[Location | None] = relationship()


class StockLog(Base):
    """The journal: one line per change of an entry. Everything a person does at once (cooking a
    recipe, putting the shopping away) shares a ``batch`` and is undone together.

    A line keeps what is needed to bring a removed entry back: its location and dates.
    """

    __tablename__ = "stock_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    # The id of the batch's first line
    batch: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    entry_id: Mapped[int | None] = mapped_column(ForeignKey("stock_entries.id", ondelete="SET NULL"), nullable=True)
    # Change of the entry's amount in the stock unit: + bought or counted more, - used, spoiled or counted less.
    # None where nothing was counted (moved, opened, a product without amounts)
    change: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    # For a product without amounts: whether the booking made it there (+1) or gone (-1)
    presence: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # The entry as it was before this line (location and dates), to restore it on undo
    location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id", ondelete="SET NULL"), nullable=True)
    best_before: Mapped[date | None] = mapped_column(Date, nullable=True)
    opened_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    frozen_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    bought_amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    # A purchase: what was paid for it, when the person said so
    price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"), nullable=True)
    shopping_item_id: Mapped[int | None] = mapped_column(
        ForeignKey("shopping_items.id", ondelete="SET NULL"), nullable=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    undone_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    undone_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)

    product: Mapped[Product] = relationship()
