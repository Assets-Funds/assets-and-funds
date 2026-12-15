from datetime import date
from decimal import Decimal

from assets_and_funds.models import BrokerOrder
from assets_and_funds.services.gains import fifo


def _o(key: str, day: int, side: str, qty: str, cash: str, kind: str = "market") -> BrokerOrder:
    return BrokerOrder(
        id=key, connection_id="c", key=key, isin="IE0000000001", name="Fund", side=side, kind=kind,
        status="completed", quantity=Decimal(qty), price=None, cash=Decimal(cash), currency="EUR",
        ordered_on=date(2026, 12, day),
    )  # fmt: skip


def test_a_sale_consumes_the_oldest_purchases_first() -> None:
    [sale] = fifo(
        [
            _o("b1", 1, "buy", "10", "100"),
            _o("b2", 2, "buy", "10", "200"),
            _o("s", 5, "sell", "15", "330"),
        ]
    )
    assert [(u.buy_order_id, u.quantity, u.cost) for u in sale.lots] == [
        ("b1", Decimal(10), Decimal(100)), ("b2", Decimal(5), Decimal(100)),
    ]  # fmt: skip
    assert (sale.gain, sale.incomplete) == (Decimal(130), False)


def test_a_sale_the_history_does_not_reach_is_incomplete() -> None:
    [sale] = fifo([_o("b", 1, "buy", "1", "100"), _o("s", 5, "sell", "2", "260")])
    assert (sale.incomplete, sale.gain) == (True, Decimal(30))  # only the covered half counts
    [bare] = fifo([_o("s", 5, "sell", "2", "260")])
    assert (bare.incomplete, bare.lots, bare.gain) == (True, [], Decimal(0))


def test_a_purchase_without_a_known_cost_makes_the_sale_incomplete() -> None:
    [sale] = fifo([_o("b", 1, "buy", "1", "0"), _o("s", 5, "sell", "1", "50")])
    assert sale.incomplete


def test_a_switch_out_realizes_nothing_and_a_switch_in_has_no_known_cost() -> None:
    sales = fifo(
        [
            _o("in", 1, "buy", "1", "100", "fund-switch"),
            _o("out", 2, "sell", "1", "100", "fund-switch"),
            _o("s", 5, "sell", "1", "120"),
        ]
    )
    assert [(s.order.id, s.incomplete) for s in sales] == [("s", True)]


def test_the_same_day_counts_purchases_before_sales_and_open_orders_are_ignored() -> None:
    open_ = _o("o", 5, "sell", "1", "1")
    open_.status = "in-progress"
    [sale] = fifo([_o("s", 5, "sell", "1", "11"), _o("b", 5, "buy", "1", "10"), open_])
    assert (sale.gain, sale.incomplete) == (Decimal(1), False)


def test_shares_by_price_win_over_the_provider_amount() -> None:
    buy, sell = _o("b", 3, "buy", "2", "999"), _o("s", 9, "sell", "2", "999")
    buy.price, sell.price = Decimal(100), Decimal(106)
    [sale] = fifo([buy, sell])
    assert sale.gain == Decimal(12)
