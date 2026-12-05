from fastapi import Depends, status

from app.config import demo_mode
from app.errors import AppError


def forbid_in_demo() -> None:
    """Actions that would spoil the shared demo account for the next visitor, show a visitor's own
    pictures to everyone, or make no sense in it (DEMO_MODE)."""
    if demo_mode():
        raise AppError(status.HTTP_403_FORBIDDEN, "demo_not_allowed", "Not available in the demo")


NOT_IN_DEMO = [Depends(forbid_in_demo)]
