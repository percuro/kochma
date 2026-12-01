"""Who eats with a household, and what they do not like or must not eat."""

from sqlalchemy import CheckConstraint, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base

LEVEL_DISLIKE = "dislike"
LEVEL_ALLERGY = "allergy"


class Eater(Base):
    """Someone the household cooks for: a member (``user_id``) or a person without a login (a child)."""

    __tablename__ = "eaters"
    __table_args__ = (UniqueConstraint("group_id", "user_id", name="uq_eater_group_user"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    # A member: shown with the account's name while the account is in the household
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    # A person without a login; NULL for a member
    name: Mapped[str | None] = mapped_column(String(60), nullable=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    dislikes: Mapped[list["Dislike"]] = relationship(cascade="all, delete-orphan", order_by="Dislike.id")


class Dislike(Base):
    """A product or a whole food group (mushrooms, nuts) someone does not like or is allergic to."""

    __tablename__ = "dislikes"
    __table_args__ = (
        CheckConstraint("(product_id IS NULL) <> (food_group IS NULL)", name="ck_dislike_one_target"),
        CheckConstraint("level IN ('dislike', 'allergy')", name="ck_dislike_level"),
        UniqueConstraint("eater_id", "product_id", name="uq_dislike_product"),
        UniqueConstraint("eater_id", "food_group", name="uq_dislike_food_group"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    eater_id: Mapped[int] = mapped_column(ForeignKey("eaters.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[int | None] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), nullable=True)
    # A key of app.services.food_groups
    food_group: Mapped[str | None] = mapped_column(String(24), nullable=True)
    level: Mapped[str] = mapped_column(String(8), nullable=False, default=LEVEL_DISLIKE)


class ProductFoodGroup(Base):
    """A food group a household has said a product belongs to (Product.food_groups_set).

    Products the household has not said anything about get theirs from their name."""

    __tablename__ = "product_food_groups"

    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), primary_key=True)
    food_group: Mapped[str] = mapped_column(String(24), primary_key=True)
