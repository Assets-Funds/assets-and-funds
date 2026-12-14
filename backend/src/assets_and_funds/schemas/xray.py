"""A&F X-ray (fase 2, §7.2) and third-party documents."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel

from assets_and_funds.schemas.common import (
    ConnectionWarning,
    DecimalStr,
    Money,
    Page,
    ProviderId,
    Source,
)

Dimension = Literal["asset-class", "region", "country", "sector", "currency"]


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
