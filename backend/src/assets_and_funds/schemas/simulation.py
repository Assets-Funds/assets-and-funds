"""The assumptions and the goal of a simulation: given on each run and never stored."""

from datetime import date
from decimal import Decimal
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from assets_and_funds.schemas.profile import Amount, ProfileKey, RequiredText


class CashFlowAssumptions(BaseModel):
    """Yearly rates as decimal fractions, and how variable pay and bills behave."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    salary_growth: Decimal = Field(ge=Decimal("-0.20"), le=Decimal("0.25"))
    inflation: Decimal = Field(ge=Decimal("-0.05"), le=Decimal("0.25"))
    # Calendar month that receives the whole variable pay; spread over the year when None.
    variable_pay_month: int | None = Field(default=None, ge=1, le=12)
    fixed_keys: frozenset[ProfileKey] = frozenset()  # expenses that do not follow inflation


class Goal(BaseModel):
    """One financial goal to evaluate at a future date.

    Attributes:
        kind: What the money is for. A savings goal is a threshold, the rest are purchases.
        amount: Target in EUR.
        currency: Only EUR.
        target_date: Day the goal is due.
        price_basis: Whether ``amount`` is in today's prices or in those of the target date.
        home_payment: Whether ``amount`` is the deposit or the full price; only for a home.
        name: What the user calls the goal; only for ``other``.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    kind: Literal["car", "home", "savings", "other"]
    amount: Amount = Field(gt=0, max_digits=14, decimal_places=2)
    currency: Literal["EUR"] = "EUR"
    target_date: date
    price_basis: Literal["today", "nominal"]
    home_payment: Literal["deposit", "full"] | None = None
    name: RequiredText | None = None

    @model_validator(mode="after")
    def validate_conditional_fields(self) -> Self:
        """Require ``home_payment`` for a home and ``name`` for ``other``, and only there."""
        if (self.kind == "home") != (self.home_payment is not None):
            raise ValueError("home_payment is required for home and only for home")
        if (self.kind == "other") != (self.name is not None):
            raise ValueError("name is required for other and only for other")
        return self
