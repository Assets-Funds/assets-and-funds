from datetime import date
from decimal import Decimal as D

from assets_and_funds.services.history import balance_on, choose_signs, month_ends, roll_back


def test_month_ends_stop_before_the_current_month_end() -> None:
    assert month_ends(date(2025, 12, 1), date(2026, 2, 10)) == [
        date(2025, 12, 31),
        date(2026, 1, 31),
    ]


def test_roll_back_and_running_balance() -> None:
    moves = [(date(2026, 1, 5), D(100)), (date(2026, 2, 5), D(-30))]
    assert roll_back(D(170), moves, date(2026, 1, 31)) == D(200)
    assert balance_on(
        [(date(2026, 1, 5), D(10)), (date(2026, 2, 5), D(7))], date(2026, 1, 31)
    ) == D(10)


def test_choose_signs_finds_the_sales_that_zero_the_position() -> None:
    assert choose_signs([D(10), D(5), D(5)], [1, 1, 1], D(0)) == [1, -1, -1]
