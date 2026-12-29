from pydantic import BaseModel, Field

from app.schemas.auth import Email


class GroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    # Language of the units and aisles the household starts with; default: the account's language
    language: str | None = Field(default=None, pattern=r"^(de|en)$")


class GroupUpdate(BaseModel):
    """Only the fields that are sent change; timezone null = the instance default."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    timezone: str | None = Field(default=None, max_length=64)
    # Renames what still has the app's name in the old language: units, aisles, places, meals, leftovers
    language: str | None = Field(default=None, pattern=r"^(de|en)$")
    # What the household pays in (one of cost_service.CURRENCIES)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    # What a week of the plan may cost, in hundredths; null = no budget
    weekly_budget_cents: int | None = Field(default=None, ge=0, le=100_000_00)
    # Which parts beyond plan, recipes and shopping list are shown; what was entered in one stays
    uses_pantry: bool | None = None
    uses_costs: bool | None = None
    uses_nutrition: bool | None = None


class MemberRead(BaseModel):
    user_id: int
    username: str
    display_name: str
    role: str
    active: bool
    # The account was deleted; what it entered stays under an anonymous name
    deleted: bool = False


class MemberUpdate(BaseModel):
    role: str | None = Field(default=None, pattern=r"^(admin|member)$")
    active: bool | None = None


class InviteCreate(BaseModel):
    """Optional body of a new household link: send it by e-mail as well."""

    email: Email | None = None


class GroupRead(BaseModel):
    id: int
    name: str
    timezone: str | None
    effective_timezone: str
    language: str
    currency: str = "EUR"
    weekly_budget_cents: int | None = None
    uses_pantry: bool = True
    uses_costs: bool = True
    uses_nutrition: bool = True
    today: str
    my_role: str
    members: list[MemberRead]


class GroupDelete(BaseModel):
    # The household's name, typed again as confirmation
    name: str = Field(min_length=1, max_length=80)
