from decimal import Decimal

import pytest

from assets_and_funds.services.deductions import gross_from_net, net_from_gross

# Across the social security ceiling, every bracket and the two tapers of the reduction.
GROSSES = (
    "9000",
    "16500",
    "19500",
    "20500",
    "24000",
    "30000",
    "45000",
    "61214.40",
    "90000",
    "200000",
    "400000",
)


def test_zero_pay_gives_zero() -> None:
    assert net_from_gross(Decimal(0), None) == 0
    assert gross_from_net(Decimal(0), None) == 0


def test_net_from_gross_matches_the_hand_calculation() -> None:
    # social security 30000 * 6.50% = 1950; work 28050; no reduction; taxable 26050
    # scale 12450 * 19% + 7750 * 24% + 5850 * 30% = 5980.50
    # minus the personal minimum 5550 * 19% = 1054.50; tax 4926; net 28050 - 4926
    assert net_from_gross(Decimal("30000"), None) == Decimal("23124.00")


@pytest.mark.parametrize("gross", GROSSES)
def test_gross_from_net_undoes_net_from_gross(gross: str) -> None:
    net = net_from_gross(Decimal(gross), None)

    assert abs(gross_from_net(net, None) - Decimal(gross)) <= Decimal("0.02")


def test_net_from_gross_never_falls_as_gross_grows() -> None:
    nets = [net_from_gross(Decimal(gross), None) for gross in range(0, 400_000, 250)]

    assert nets == sorted(nets)


def test_the_user_rate_replaces_the_assumption() -> None:
    assert net_from_gross(Decimal("30000"), Decimal("0.20")) == Decimal("24000.00")
    assert gross_from_net(Decimal("24000"), Decimal("0.20")) == Decimal("30000.00")
