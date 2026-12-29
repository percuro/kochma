from datetime import datetime
from fractions import Fraction

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint, func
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


class Location(Base):
    """Where things are kept: fridge, freezer, cupboard. The pantry is grouped by ``position``."""

    __tablename__ = "locations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # A freezer: what goes in notes the day it was frozen
    frozen: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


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
    # "Apfel" and "Äpfel" once the household wrote both (app.services.word_forms): a line shows the
    # form that suits its amount. ``name`` stays how the product was first written.
    singular: Mapped[str | None] = mapped_column(String(120), nullable=True)
    plural: Mapped[str | None] = mapped_column(String(120), nullable=True)

    # ----- Pantry -----
    # Whether the pantry keeps count of it: None = not asked yet, False = never (water, ice cubes)
    tracked: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Only "there" or "used up", no amount: salt, oil, spices
    presence_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # The unit the pantry counts it in; set by the first purchase
    stock_unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id"), nullable=True)
    # Below this (in the stock unit) it goes on the shopping list
    min_amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id", ondelete="SET NULL"), nullable=True)
    # How long it usually keeps once bought; suggests the best-before date
    shelf_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Counts up with every booking: a count made before someone else booked is not taken over silently
    stock_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # The household has said which food groups it belongs to (ProductFoodGroup); else they come from its name
    food_groups_set: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    # Its food in the food composition table (app.services.nutrition_data): a BLS code, "-" for what
    # counts as nothing, NULL for none. Only read when nutrition_set says the household chose it;
    # otherwise the food comes from the product's name, each time anew.
    nutrition_code: Mapped[str | None] = mapped_column(String(8), nullable=True)
    nutrition_set: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    # The last price: ``price_cents`` was paid for ``price_amount`` of the stock unit (a purchase put
    # away with its price, or what the household said). NULL: no price known
    price_cents: Mapped[int | None] = mapped_column(Integer, nullable=True)
    price_amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    # Its picture in the pantry (app.services.product_picture): an emoji the household chose (NULL:
    # the one of its name) and the file of a photo of its own (app.services.photo_store)
    emoji: Mapped[str | None] = mapped_column(String(16), nullable=True)
    photo: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # How often it was ticked on the shopping list: what is bought often is suggested first
    times_bought: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Leftovers of this recipe, counted in portions; never offered for lines or the shopping list
    leftover_recipe_id: Mapped[int | None] = mapped_column(
        ForeignKey("recipes.id", ondelete="SET NULL", name="fk_products_leftover_recipe_id"), nullable=True
    )

    aisle: Mapped[Aisle | None] = relationship()
    stock_unit: Mapped[Unit | None] = relationship()
    location: Mapped[Location | None] = relationship()
    units: Mapped[list["ProductUnit"]] = relationship(cascade="all, delete-orphan", order_by="ProductUnit.id")


class ProductUnit(Base):
    """What one unit of a product is in its stock unit: 1 pack of butter = 250 g, 1 tbsp of flour = 10 g."""

    __tablename__ = "product_units"
    __table_args__ = (UniqueConstraint("product_id", "unit_id", name="uq_product_unit"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    unit_id: Mapped[int] = mapped_column(ForeignKey("units.id"), nullable=False)
    # One ``unit`` is this much of the product's stock unit
    amount: Mapped[Fraction] = mapped_column(Quantity, nullable=False)

    unit: Mapped[Unit] = relationship()


class ProductCode(Base):
    """A barcode (EAN/UPC) a household has given a product, with what one pack holds."""

    __tablename__ = "product_codes"
    __table_args__ = (UniqueConstraint("group_id", "code", name="uq_product_code"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    # Digits only, with a valid check digit (EAN-8, EAN-13, UPC-A, UPC-E)
    code: Mapped[str] = mapped_column(String(14), nullable=False)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    # One pack: 250 g, 1 l, 6 pieces; NULL = not known, the amount is asked for
    amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    product: Mapped[Product] = relationship()
    unit: Mapped[Unit | None] = relationship()
