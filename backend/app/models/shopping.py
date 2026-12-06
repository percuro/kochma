from datetime import date, datetime
from fractions import Fraction

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.db.types import Quantity
from app.models.product import Product, Unit
from app.models.recipe import Recipe


class ShoppingItem(Base):
    """One line of the household's shopping list."""

    __tablename__ = "shopping_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id"), nullable=True)
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # The recipe the line was added for; several recipes merged into one line leave it empty
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"), nullable=True)
    checked: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    checked_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    # Put into the pantry (or skipped there) after it was bought: not offered a second time
    stocked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Counts up when the line itself changes (not when it is ticked): see shopping_service.update
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    product: Mapped[Product] = relationship()
    unit: Mapped[Unit | None] = relationship()
    recipe: Mapped[Recipe | None] = relationship()


class Store(Base):
    """A shop the household buys in. It walks the household's aisles in an order of its own and
    leaves out those it does not have; without a store the list is in the order of the aisles."""

    __tablename__ = "stores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class StoreAisle(Base):
    """Where an aisle comes in a store, and whether the store has it at all. An aisle without a
    row (added after the store was put in order) comes last."""

    __tablename__ = "store_aisles"
    __table_args__ = (UniqueConstraint("store_id", "aisle_id", name="uq_store_aisles_store_aisle"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    store_id: Mapped[int] = mapped_column(ForeignKey("stores.id", ondelete="CASCADE"), nullable=False, index=True)
    aisle_id: Mapped[int] = mapped_column(ForeignKey("aisles.id", ondelete="CASCADE"), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hidden: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Staple(Base):
    """Something bought regularly (milk every week): on ``next_on`` it goes on the list by itself,
    unless it is on it already, and the day moves on by ``every_days``."""

    __tablename__ = "shopping_staples"
    __table_args__ = (UniqueConstraint("group_id", "product_id", name="uq_shopping_staples_group_product"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False)
    amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id"), nullable=True)
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    every_days: Mapped[int] = mapped_column(Integer, nullable=False)
    next_on: Mapped[date] = mapped_column(Date, nullable=False)
    paused: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # In whose name the line is added
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    product: Mapped[Product] = relationship()
    unit: Mapped[Unit | None] = relationship()
