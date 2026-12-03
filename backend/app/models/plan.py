from datetime import date, datetime
from fractions import Fraction

from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.db.types import Quantity
from app.models.product import Product, Unit
from app.models.recipe import Recipe

# What a day of the plan holds
KIND_RECIPE = "recipe"
KIND_LEFTOVERS = "leftovers"
KIND_NOTE = "note"
# Something from the pantry as it is: an apple, a yoghurt
KIND_PRODUCT = "product"
KINDS = (KIND_RECIPE, KIND_LEFTOVERS, KIND_NOTE, KIND_PRODUCT)

# What a meal of the day is, and what a recipe suits: the plan offers fitting recipes first
MEAL_BREAKFAST = "breakfast"
MEAL_MAIN = "main"
MEAL_SNACK = "snack"
MEAL_KINDS = (MEAL_BREAKFAST, MEAL_MAIN, MEAL_SNACK)


class MealSlot(Base):
    """A meal of the day (breakfast, lunch, a snack); the household sets its own, the plan is sorted by ``position``."""

    __tablename__ = "meal_slots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(60), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # breakfast, main or snack (MEAL_KINDS); None: something else
    kind: Mapped[str | None] = mapped_column(String(10), nullable=True)


class PlanEntry(Base):
    """One thing on the meal plan: a recipe, leftovers from the pantry, or a note ("eating out")."""

    __tablename__ = "plan_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    day: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    # None: no meal (the meal it was in has been removed)
    slot_id: Mapped[int | None] = mapped_column(ForeignKey("meal_slots.id", ondelete="SET NULL"), nullable=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    kind: Mapped[str] = mapped_column(String(10), nullable=False)
    recipe_id: Mapped[int | None] = mapped_column(ForeignKey("recipes.id", ondelete="SET NULL"), nullable=True)
    # The recipe's title when it was planned: stays readable when the recipe is deleted
    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # Leftovers: the product that holds them in the pantry
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="SET NULL"), nullable=True)
    servings: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Something from the pantry: how much of the product (None: some)
    amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    unit_id: Mapped[int | None] = mapped_column(
        ForeignKey("units.id", ondelete="SET NULL", name="fk_plan_entries_unit_id"), nullable=True
    )
    # Leftovers of a recipe cooked ahead: the entry of the day it is cooked (meal prep)
    prep_entry_id: Mapped[int | None] = mapped_column(
        ForeignKey("plan_entries.id", ondelete="SET NULL", name="fk_plan_entries_prep_entry_id"), nullable=True
    )
    # A recipe cooked ahead: portions that go into the freezer, beyond the meals planned with it
    freeze: Mapped[int | None] = mapped_column(Integer, nullable=True)
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    done_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cook_log_id: Mapped[int | None] = mapped_column(ForeignKey("cook_log.id", ondelete="SET NULL"), nullable=True)
    # Its ingredients were put on the shopping list
    shopped_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    slot: Mapped[MealSlot | None] = relationship()
    recipe: Mapped[Recipe | None] = relationship()
    product: Mapped[Product | None] = relationship()
    unit: Mapped[Unit | None] = relationship()
    # Meal prep: the entry it was cooked ahead in, and the meals cooked ahead in this one
    prep_entry: Mapped["PlanEntry | None"] = relationship(remote_side="PlanEntry.id", back_populates="prep_meals")
    prep_meals: Mapped[list["PlanEntry"]] = relationship(
        back_populates="prep_entry", order_by="(PlanEntry.day, PlanEntry.id)", passive_deletes=True
    )
