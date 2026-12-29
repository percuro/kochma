from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

Secret = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{16,128}$")]


class ConnectConfirm(BaseModel):
    """What the overview asked for, confirmed by the person who is logged in here."""

    # The overview's own mark of this request; it goes back unchanged
    state: Secret
    # PKCE with S256 (RFC 7636): only who knows the secret behind it can use the code
    code_challenge: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]
    scopes: list[Annotated[str, StringConstraints(min_length=1, max_length=20)]] = Field(min_length=1, max_length=10)
    group_id: int


class ConnectConfirmed(BaseModel):
    # VORZIMMA_URL with the one-time code in the fragment
    redirect_to: str


class ConnectExchange(BaseModel):
    code: Secret
    code_verifier: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._~-]{43,128}$")]


class Connected(BaseModel):
    token: str
    # What it may do: what was asked for, as far as this version knows it
    scopes: list[str]
    group_id: int
    group_name: str
    # The person's name here, for "connected as …"
    account: str


class ConnectInvite(BaseModel):
    """Nothing in it is needed; without a body the link is simply made."""

    # The link made before for the same person: it stops working, so nobody ever holds two of them
    instead_of: Secret | None = None


class ConnectInvitation(BaseModel):
    """A one-time invitation; it goes to /connect in the fragment, as "invite"."""

    token: str
    expires_at: datetime
