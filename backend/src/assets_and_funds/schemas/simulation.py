"""The assumptions of a simulation: given on each run and never stored."""

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from assets_and_funds.schemas.profile import ProfileKey


class CashFlowAssumptions(BaseModel):
    """Yearly rates as decimal fractions, and how variable pay and bills behave."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    salary_growth: Decimal = Field(ge=Decimal("-0.20"), le=Decimal("0.25"))
    inflation: Decimal = Field(ge=Decimal("-0.05"), le=Decimal("0.25"))
    # Calendar month that receives the whole variable pay; spread over the year when None.
    variable_pay_month: int | None = Field(default=None, ge=1, le=12)
    fixed_keys: frozenset[ProfileKey] = frozenset()  # expenses that do not follow inflation
