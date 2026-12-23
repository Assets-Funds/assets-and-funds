"""A&F X-ray (fase 2, §7.2) and third-party documents."""

import re
from decimal import Decimal
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from assets_and_funds.schemas.common import (
    ConnectionWarning,
    DecimalStr,
    Money,
    Page,
    ProviderId,
    Source,
)

Dimension = Literal["asset-class", "region", "country", "sector", "currency", "provider"]
BreakdownDimension = Literal["asset-class", "region", "country", "sector", "currency"]
BUCKETS = {
    "asset-class": frozenset(
        {"cash", "equity", "fixed-income", "money-market", "real-estate", "mixed", "other"}
    ),
    "region": frozenset(
        {"north-america", "latin-america", "europe", "africa", "middle-east", "asia-pacific"}
    ),
    "sector": frozenset(
        {
            "communication-services",
            "consumer-discretionary",
            "consumer-staples",
            "energy",
            "financials",
            "health-care",
            "industrials",
            "information-technology",
            "materials",
            "real-estate",
            "utilities",
        }
    ),
}


class BreakdownInput(BaseModel):
    """A dated instrument allocation supplied by its owner."""

    model_config = ConfigDict(extra="forbid")

    isin: str = Field(min_length=12, max_length=12, pattern=r"^[A-Z0-9]{12}$")
    dimension: BreakdownDimension
    as_of: AwareDatetime
    source: str = Field(min_length=1, max_length=200)
    buckets: dict[str, Decimal] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_weights(self) -> BreakdownInput:
        """Reject invalid or excessive allocations instead of normalising them."""
        if not self.source.strip():
            raise ValueError("source cannot be blank")
        if any(
            not k or k == "unclassified" or not k.replace("-", "").isalnum() for k in self.buckets
        ):
            raise ValueError("invalid bucket code")
        if self.dimension in BUCKETS and not set(self.buckets) <= BUCKETS[self.dimension]:
            raise ValueError("unknown bucket for dimension")
        if self.dimension == "country" and any(
            not re.fullmatch(r"[A-Z]{2}", k) for k in self.buckets
        ):
            raise ValueError("country buckets must be ISO alpha-2 codes")
        if self.dimension == "currency" and any(
            not re.fullmatch(r"[A-Z]{3}", k) for k in self.buckets
        ):
            raise ValueError("currency buckets must be ISO currency codes")
        if any(not v.is_finite() or v <= 0 or v > 1 for v in self.buckets.values()):
            raise ValueError("weights must be finite and between zero and one")
        if sum(self.buckets.values(), Decimal(0)) > 1:
            raise ValueError("weights cannot sum above one")
        return self


class DimensionCoverage(BaseModel):
    """How much of the portfolio the data covers in one dimension, and how old that data is."""

    dimension: Dimension
    covered: DecimalStr
    as_of: AwareDatetime


class Bucket(BaseModel):
    """Weight of one bucket (a sector, a country...) in a dimension."""

    bucket: str
    weight: DecimalStr


class Exposure(BaseModel):
    """Breakdown of the portfolio along one dimension."""

    dimension: Dimension
    buckets: list[Bucket]


class TopHolding(BaseModel):
    """One of the largest underlying holdings, looking through funds."""

    name: str
    isin: str | None
    weight: DecimalStr


class XRayCosts(BaseModel):
    """Weighted total expense ratio and its yearly cost."""

    weighted_ter: DecimalStr | None
    annual_cost: Money | None


class PortfolioXRay(BaseModel):
    """A&F's own breakdown of the whole portfolio. Not a Morningstar product."""

    as_of: AwareDatetime
    total_value: Money
    coverage: list[DimensionCoverage]
    exposures: list[Exposure]
    top_holdings: list[TopHolding]
    concentration_index: DecimalStr | None
    costs: XRayCosts
    warnings: list[ConnectionWarning]


DocumentKind = Literal["morningstar-xray", "tax-report", "cost-report", "mifid-report", "statement"]


class Document(BaseModel):
    """A third-party document, stored untouched."""

    id: str
    provider_id: ProviderId
    kind: DocumentKind
    period: str | None
    created_at: AwareDatetime
    size_bytes: int
    media_type: str
    source: Source


class DocumentPage(Page[Document]):
    """Documents."""
