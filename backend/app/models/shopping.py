from datetime import datetime
from fractions import Fraction

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, func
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
