"""Realized gains by FIFO from the stored orders of one connection and instrument."""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from assets_and_funds.models import BrokerOrder


@dataclass
class _Lot:
    order_id: str
    quantity: Decimal  # still open
    unit_cost: Decimal
    carried: bool  # came by a fund switch: the cost it carried over is not known


@dataclass(frozen=True)
class LotUse:
    """The part of a purchase that a sale consumed."""

    buy_order_id: str
    quantity: Decimal
    cost: Decimal
    proceeds: Decimal


@dataclass(frozen=True)
class Sale:
    """One sale matched against purchases. ``incomplete`` when the history cannot cover it."""

    order: BrokerOrder
    day: date
    lots: list[LotUse] = field(default_factory=list)
    gain: Decimal = Decimal(0)
    incomplete: bool = False


def fifo(orders: Iterable[BrokerOrder]) -> list[Sale]:
    """Match each completed sale with the oldest purchases of the same connection and ISIN.

    A sale is ``incomplete`` when the purchases do not reach its quantity, when a purchase has
    no known cost (shares bought show an amount of 0) or when it came by a fund switch, whose
    carried-over cost the provider does not give. Switches out of a fund realize nothing (they
    are tax neutral in Spain) and are left out.
    shortcut: the two-month rule is not applied (fase 2, §6.2).
    """
    groups: dict[tuple[str, str], list[BrokerOrder]] = defaultdict(list)
    for o in orders:
        if o.status == "completed" and o.quantity:
            groups[(o.connection_id, o.isin)].append(o)
    sales: list[Sale] = []
    for group in groups.values():
        # Same day: purchases first, since an order has no time of day.
        group.sort(key=lambda o: (o.ordered_on, o.side == "sell"))
        lots: list[_Lot] = []
        for o in group:
            quantity = o.quantity or Decimal(0)
            if o.side == "buy":
                lots.append(
                    _Lot(o.id, quantity, _value(o, quantity) / quantity, o.kind == "fund-switch")
                )
            elif o.kind != "fund-switch":
                sales.append(_sell(o, quantity, lots))
    return sales


def _value(order: BrokerOrder, quantity: Decimal) -> Decimal:
    """Amount of an order: shares by price when known, since the provider amount is unreliable."""
    return quantity * order.price if order.price else order.cash


def _sell(order: BrokerOrder, quantity: Decimal, lots: list[_Lot]) -> Sale:
    unit_proceeds = _value(order, quantity) / quantity
    left, uses, incomplete = quantity, [], False
    while left > 0 and lots:
        lot = lots[0]
        take = min(left, lot.quantity)
        uses.append(LotUse(lot.order_id, take, take * lot.unit_cost, take * unit_proceeds))
        incomplete |= lot.carried or lot.unit_cost == 0
        lot.quantity -= take
        left -= take
        if lot.quantity == 0:
            lots.pop(0)
    incomplete |= left > 0
    gain = sum((u.proceeds - u.cost for u in uses), Decimal(0))
    return Sale(order, order.ordered_on, uses, gain, incomplete)
