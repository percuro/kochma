from datetime import datetime
from fractions import Fraction

from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.db.types import Quantity

KIND_MASS = "mass"
KIND_VOLUME = "volume"
KIND_COUNT = "count"


class Unit(Base):
    """A unit of a household: g, ml, tbsp, pack.

    Mass and volume units have a fixed ``factor`` to grams or millilitres and convert among
    themselves. A counting unit (piece, can, bunch) has none: how much a can holds depends on
    the product.
    """

    __tablename__ = "units"
    __table_args__ = (UniqueConstraint("group_id", "name_key", name="uq_unit_group_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(24), nullable=False)
    # Shown from two on ("2 Zehen"); NULL = like the name
    plural: Mapped[str | None] = mapped_column(String(24), nullable=True)
    name_key: Mapped[str] = mapped_column(String(24), nullable=False)
    # The unit of the built-in catalogue this one was made from (app.services.unit_catalog); NULL = own unit
    key: Mapped[str | None] = mapped_column(String(16), nullable=True)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    factor: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)


class Aisle(Base):
    """A department of the shop; the shopping list is sorted by ``position``."""

    __tablename__ = "aisles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Product(Base):
    """What a household cooks with and buys: one row per thing, shared by recipes, list and pantry."""

    __tablename__ = "products"
    __table_args__ = (UniqueConstraint("group_id", "name_key", name="uq_product_group_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    # The name as it is compared: lower case, single spaces
    name_key: Mapped[str] = mapped_column(String(120), nullable=False)
    aisle_id: Mapped[int | None] = mapped_column(ForeignKey("aisles.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    aisle: Mapped[Aisle | None] = relationship()
