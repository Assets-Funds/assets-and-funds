"""Approximate the annual net pay of a Spanish gross salary, and the gross behind a net one.

This is an approximation for a suggestion the user reviews, not tax advice: common regime, a
single person without dependants, no foral regimes and no regional scale. The deduction rate of
the user replaces it.

Checked against BOE and Seguridad Social:

- Employee contribution of 6.50% on a permanent contract (6.55% on a temporary one); the MEI part
  was read by automatic page extraction.
- Contribution cap of 61,214.40 (12 times the monthly maximum of 5,101.20).
- Other expenses of 2,000 (LIRPF art. 19.2.f) and personal minimum of 5,550 (art. 57).
- Work income reduction bands (art. 20); the reduction applies only when other income does not
  exceed 6,500.

NOT verified: the brackets and top rate of the withholding scale.

Limitations, as possible omissions not confirmed: the low-earner reduction (RIRPF art. 85.3), the
exemption threshold (art. 81), the 43% cap on the quota (art. 85.4) and the solidarity
contribution above the contribution cap.

Sources:
    https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764
    https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820
    https://www.seg-social.es/wps/portal/wss/internet/Trabajadores/CotizacionRecaudacionTrabajadores/36537
"""

from decimal import Decimal

from assets_and_funds.services.valuation import CENT, cents

ASSUMPTION_VERSION = "es-2026.1"
"""Version of the approximation below (common regime, single person, no dependants)."""

SOCIAL_SECURITY_RATE = Decimal("0.0650")
"""Employee share of social security, approximated."""

SOCIAL_SECURITY_CEILING = Decimal("61214.40")
"""Annual gross above which no more social security is deducted."""

OTHER_WORK_EXPENSES = Decimal("2000")
"""Flat deductible expenses of employment income."""

FULL_REDUCTION_LIMIT = Decimal("14852")
"""Highest work income that gets the full reduction."""

FULL_REDUCTION = Decimal("7302")
"""Reduction on work income up to the first limit."""

FIRST_TAPER = Decimal("1.75")
"""Reduction lost per euro above the first limit."""

SECOND_REDUCTION_LIMIT = Decimal("17673.52")
"""Work income where the second taper starts."""

SECOND_REDUCTION = Decimal("2364.34")
"""Reduction at the start of the second taper."""

SECOND_TAPER = Decimal("1.14")
"""Reduction lost per euro above the second limit."""

REDUCTION_END = Decimal("19747.50")
"""Work income above which there is no reduction."""

TAX_BRACKETS = (
    (Decimal("12450"), Decimal("0.19")),
    (Decimal("20200"), Decimal("0.24")),
    (Decimal("35200"), Decimal("0.30")),
    (Decimal("60000"), Decimal("0.37")),
    (Decimal("300000"), Decimal("0.45")),
)
"""Upper limit and rate of each bracket of the withholding scale."""

TOP_RATE = Decimal("0.47")
"""Rate above the last bracket."""

PERSONAL_MINIMUM = Decimal("5550")
"""Taxable income of a single person that is not taxed."""


def _reduction(work: Decimal) -> Decimal:
    if work <= FULL_REDUCTION_LIMIT:
        return FULL_REDUCTION
    if work <= SECOND_REDUCTION_LIMIT:
        return FULL_REDUCTION - FIRST_TAPER * (work - FULL_REDUCTION_LIMIT)
    if work <= REDUCTION_END:
        return SECOND_REDUCTION - SECOND_TAPER * (work - SECOND_REDUCTION_LIMIT)
    return Decimal(0)


def _scale(taxable: Decimal) -> Decimal:
    tax = Decimal(0)
    lower = Decimal(0)
    for upper, rate in TAX_BRACKETS:
        tax += max(Decimal(0), min(taxable, upper) - lower) * rate
        lower = upper
    return tax + max(Decimal(0), taxable - lower) * TOP_RATE


def net_from_gross(gross: Decimal, rate: Decimal | None) -> Decimal:
    """Return the annual take-home pay of an annual gross salary.

    Args:
        gross: Annual gross pay in EUR.
        rate: Effective deduction rate of the user as a fraction, or ``None`` to use the
            assumption ``ASSUMPTION_VERSION``.

    Returns:
        The annual net pay in EUR, rounded to cents.
    """
    if rate is not None:
        return cents(gross * (1 - rate))
    work = gross - SOCIAL_SECURITY_RATE * min(gross, SOCIAL_SECURITY_CEILING)
    taxable = max(Decimal(0), work - OTHER_WORK_EXPENSES - _reduction(work))
    tax = max(Decimal(0), _scale(taxable) - _scale(PERSONAL_MINIMUM))
    return cents(work - tax)


def gross_from_net(net: Decimal, rate: Decimal | None) -> Decimal:
    """Return the annual gross salary that leaves an annual take-home pay.

    Args:
        net: Annual net pay in EUR.
        rate: Effective deduction rate of the user as a fraction below one, or ``None`` to use
            the assumption ``ASSUMPTION_VERSION``.

    Returns:
        The annual gross pay in EUR, rounded to cents.
    """
    if net <= 0:
        return cents(Decimal(0))
    if rate is not None:
        return cents(net / (1 - rate))
    # The net only grows with the gross, so search the lowest gross, in cents, that reaches it.
    low, high = 0, int(net / CENT)
    while net_from_gross(high * CENT, None) < net:
        low, high = high, high * 2
    while high - low > 1:
        middle = (low + high) // 2
        if net_from_gross(middle * CENT, None) < net:
            low = middle
        else:
            high = middle
    return high * CENT
