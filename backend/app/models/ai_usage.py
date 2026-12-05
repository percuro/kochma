from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.database import Base

# What the model was asked for
KIND_IMPORT = "import"
KIND_WISH = "wish"


class AiUsage(Base):
    """One request to the model (a recipe read from photos or a text, or a wish for the week): who
    asked, with what, and what it cost in tokens.

    Counts towards the household's daily limit and lets an operator see where the key's
    spending comes from. What was sent and what came back is not kept.
    """

    __tablename__ = "ai_usage"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    group_id: Mapped[int] = mapped_column(ForeignKey("groups.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    kind: Mapped[str] = mapped_column(String(10), nullable=False, default=KIND_IMPORT, server_default=KIND_IMPORT)
    model: Mapped[str] = mapped_column(String(64), nullable=False)
    images: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    text_chars: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    input_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # An import: how many recipes came back (0 = the material held none); a wish: how many recipes were sent
    recipes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now(), index=True)
