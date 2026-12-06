from datetime import date, datetime
from fractions import Fraction

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base
from app.db.types import Quantity
from app.models.product import Product, Unit

MAX_PHOTOS_PER_RECIPE = 5


class Recipe(Base):
    __tablename__ = "recipes"
    __table_args__ = (CheckConstraint("servings > 0", name="ck_recipe_servings"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    servings: Mapped[int] = mapped_column(Integer, nullable=False, default=4)
    prep_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cook_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    source_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # Under which licence the recipe may be passed on ("CC BY-SA 4.0"), whom to name, and what
    # was changed ("translated"): what the licence of a recipe from Wikibooks asks for. Until 0.8
    # such recipes shipped with the app as a catalogue; the ones a household saved keep these.
    source_license: Mapped[str | None] = mapped_column(String(40), nullable=True)
    source_credit: Mapped[str | None] = mapped_column(String(300), nullable=True)
    source_note: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # The catalogue recipe it was saved from ("wb-de-11441"), kept as where it is from
    catalog_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    # To do the day before ("soak the beans"); the evening reminder and the plan say it
    prep_ahead: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # The meals it suits, comma separated ("breakfast,snack"; see plan.MEAL_KINDS); None: not said
    meals: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # Counts up with every change: a form that was opened before someone else saved is told so
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    ingredients: Mapped[list["Ingredient"]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan", order_by="Ingredient.position"
    )
    steps: Mapped[list["Step"]] = relationship(cascade="all, delete-orphan", order_by="Step.position")
    tags: Mapped[list["RecipeTag"]] = relationship(cascade="all, delete-orphan", order_by="RecipeTag.name_key")
    photos: Mapped[list["RecipePhoto"]] = relationship(
        back_populates="recipe", cascade="all, delete-orphan", order_by="RecipePhoto.position"
    )


class Ingredient(Base):
    """One line of a recipe: how much of which product, and how ("finely chopped")."""

    __tablename__ = "ingredients"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    # Heading the line stands under ("Dough", "Topping"); NULL = none
    section: Mapped[str | None] = mapped_column(String(80), nullable=True)
    amount: Mapped[Fraction | None] = mapped_column(Quantity, nullable=True)
    unit_id: Mapped[int | None] = mapped_column(ForeignKey("units.id"), nullable=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    note: Mapped[str | None] = mapped_column(String(200), nullable=True)

    recipe: Mapped[Recipe] = relationship(back_populates="ingredients")
    unit: Mapped[Unit | None] = relationship()
    product: Mapped[Product] = relationship()


class Step(Base):
    __tablename__ = "steps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)


class RecipeTag(Base):
    __tablename__ = "recipe_tags"
    __table_args__ = (UniqueConstraint("recipe_id", "name_key", name="uq_recipe_tag"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(40), nullable=False)
    name_key: Mapped[str] = mapped_column(String(40), nullable=False)


class RecipePhoto(Base):
    """A photo of a recipe; the first one is its cover.

    The image is two files in the photo directory (app.services.photo_store): ``file`` and a
    small copy for lists. Both are JPEGs the server wrote itself from what was sent.
    """

    __tablename__ = "recipe_photos"
    __table_args__ = (CheckConstraint("bytes > 0", name="ck_photo_bytes"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Random file name inside the household's directory, e.g. "3f2a….jpg"; also its address
    file: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # Both files together
    bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    width: Mapped[int] = mapped_column(Integer, nullable=False)
    height: Mapped[int] = mapped_column(Integer, nullable=False)
    # Whose picture it is, when it is not the household's own (a catalogue picture from Commons)
    credit: Mapped[str | None] = mapped_column(String(200), nullable=True)
    license: Mapped[str | None] = mapped_column(String(40), nullable=True)
    source_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())

    recipe: Mapped[Recipe] = relationship(back_populates="photos")


class CookLog(Base):
    """A recipe was cooked: tells when it was last on the table."""

    __tablename__ = "cook_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    cooked_on: Mapped[date] = mapped_column(Date, nullable=False)
    servings: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # What the cook wants to remember for next time ("less salt")
    note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())


class RecipeRating(Base):
    """How much one person liked a recipe: one to five stars, one rating per person."""

    __tablename__ = "recipe_ratings"
    __table_args__ = (
        UniqueConstraint("recipe_id", "user_id", name="uq_recipe_rating"),
        CheckConstraint("stars BETWEEN 1 AND 5", name="ck_recipe_rating_stars"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, index=True)
    # An account that is deleted keeps its ratings under its anonymous name, like everything it entered
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    stars: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())


class RecipeShare(Base):
    """A link under which one recipe can be read without an account (app.services.share_service).

    The token is the address and is kept as it is: whoever can read this table can read the recipe
    next to it, so a hash would protect nothing, and the household can look its link up again.
    One link per recipe; taking it back deletes the row.
    """

    __tablename__ = "recipe_shares"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False, unique=True)
    token: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
