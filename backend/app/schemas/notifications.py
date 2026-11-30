from pydantic import BaseModel, Field


class NotifySettings(BaseModel):
    """Which reminders an account wants, and when; every one can be switched off.

    The hours are in each household's time zone; they apply to every household of the account."""

    # In the morning: what runs out today or tomorrow, or is past its date
    expiring: bool = True
    morning_hour: int = Field(default=9, ge=0, le=23)
    # In the evening, for tomorrow's recipes: take out of the freezer, the recipe's own note
    prep: bool = True
    # In the evening: what tomorrow's recipes lack and is not on the shopping list
    missing: bool = True
    evening_hour: int = Field(default=18, ge=0, le=23)


class NotificationsRead(BaseModel):
    settings: NotifySettings
    # This device (the current login) receives push notifications
    this_device: bool
    # Devices of the account that receive them
    devices: int


class SubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=80, max_length=100)
    auth: str = Field(min_length=16, max_length=50)


class PushSubscriptionWrite(BaseModel):
    """What PushSubscription.toJSON() gives in the browser, plus the interface language."""

    endpoint: str = Field(min_length=10, max_length=1000)
    keys: SubscriptionKeys
    locale: str | None = Field(default=None, max_length=5)


class PushSubscriptionDelete(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
