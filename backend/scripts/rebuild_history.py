r"""Rebuild the month-end net worth of the registered entities from the user's own exports.

One-off tool, run on the host (the exports never enter the repository or the container)::

    uv run --with openpyxl --with xlrd python scripts/rebuild_history.py \\
        --downloads ~/Downloads --live live.json > series.json
    docker compose exec -T backend aaf snapshots backfill < series.json

``live.json`` holds the latest synced values (``today``, ``myinvestor_cash``, ``t212_cash``,
``funds``: ISIN -> {units, price}, ``stocks_eur``, ``t212_positions_eur``). The result is a JSON
list of ``{"day", "by_provider", "approximated"}``.
"""

import argparse
import csv
import json
import sys
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import openpyxl
import xlrd

from assets_and_funds.services.history import (
    balance_on,
    choose_signs,
    month_ends,
    roll_back,
)

FIRST = date(2025, 12, 1)
STOCK_HINTS = (
    "ALIBABA",
    "CARRIER",
    "IBERDROLA",
    "REPSOL",
    "BAYER",
    "FERROVIAL",
    "AMAZON",
    "KRATOS",
    "NVIDIA",
    "COPPER",
)


def dmy(text: str) -> date:
    return datetime.strptime(text, "%d/%m/%Y").date()  # noqa: DTZ007


def num(text: str) -> Decimal:
    return Decimal(text.replace(".", "").replace(",", ".") if "," in text else text)


def read_csv(path: Path) -> list[list[str]]:
    # the export mangles some accents: decode leniently, only amounts and dates matter
    text = path.read_bytes().decode("utf8", errors="replace")
    return list(csv.reader(text.splitlines(), delimiter=";"))[1:]


def bbva(path: Path) -> list[tuple[date, Decimal]]:
    """Running balance per row, oldest first (the file lists newest first)."""
    sheet = openpyxl.load_workbook(path, data_only=True).active
    rows = [r for r in sheet.iter_rows(min_row=6, values_only=True) if r[2]]
    return [(dmy(r[2]), Decimal(str(r[7]))) for r in reversed(rows)]


def santander(path: Path) -> list[tuple[date, Decimal]]:
    sheet = xlrd.open_workbook(path).sheet_by_index(0)
    rows = [sheet.row_values(i) for i in range(sheet.nrows) if sheet.cell_type(i, 4) == 2]  # noqa: PLR2004
    return [(dmy(r[0]), Decimal(str(r[4]))) for r in reversed(rows)]


def interpolate(points: list[tuple[date, Decimal]], day: date) -> Decimal:
    """Linear price between the nearest known points; flat outside them."""
    if day <= points[0][0]:
        return points[0][1]
    for (d0, p0), (d1, p1) in zip(points, points[1:], strict=False):
        if d0 <= day <= d1:
            span = (d1 - d0).days or 1
            return p0 + (p1 - p0) * Decimal((day - d0).days) / Decimal(span)
    return points[-1][1]


def myinvestor(
    downloads: Path, live: dict[str, Any], days: list[date]
) -> dict[date, tuple[Decimal, list[str]]]:
    cash = [
        (dmy(r[0]), num(r[3])) for r in read_csv(downloads / "Movimientos Mi Cuenta MyInvestor.csv")
    ]
    cash_rows = [
        (dmy(r[0]), r[2], num(r[3]))
        for r in read_csv(downloads / "Movimientos Mi Cuenta MyInvestor.csv")
    ]
    orders = [
        (dmy(r[0]), r[1], num(r[2].split()[0]), num(r[3]))
        for r in read_csv(downloads / "Órdenes 1340865.csv")
        if r[4] == "Finalizada"
    ]
    orders.sort()
    # hint the direction of each order from the cash account: money out = buy, money in = sell
    free = list(range(len(cash_rows)))
    hints: list[int] = []
    for when, _, amount, _units in orders:
        near = [
            i
            for i in free
            if abs((cash_rows[i][0] - when).days) <= 6  # noqa: PLR2004
            and abs(abs(cash_rows[i][2]) - amount) <= max(amount / 50, Decimal("0.05"))
        ]
        if near:
            i = min(near, key=lambda k: abs((cash_rows[k][0] - when).days))
            free.remove(i)
            hints.append(1 if cash_rows[i][2] < 0 else -1)
        else:
            hints.append(0)
    by_isin: dict[str, list[int]] = defaultdict(list)
    for i, o in enumerate(orders):
        by_isin[o[1]].append(i)
    values: dict[date, Decimal] = defaultdict(Decimal)
    notes: dict[date, list[str]] = defaultdict(list)
    today = date.fromisoformat(live["today"])
    for isin, idx in by_isin.items():
        held = Decimal(live["funds"].get(isin, {}).get("units", "0"))
        price_live = Decimal(live["funds"].get(isin, {}).get("price", "0"))
        units = [orders[i][3] for i in idx]
        # a live position may already include an order still "En curso" in the file
        signs = None
        for target in (held, held - Decimal(live.get("pending", {}).get(isin, "0"))):
            try:
                signs = choose_signs(units, [hints[i] for i in idx], target)
                break
            except ValueError:
                continue
        if signs is None:
            raise SystemExit(f"cannot reconcile orders of {isin}")
        if max(units) < 1:  # shortcut: units too coarse to price (money-market share): use cost
            for day in days:
                v = sum(
                    (
                        s * orders[i][2]
                        for s, i in zip(signs, idx, strict=True)
                        if orders[i][0] <= day
                    ),
                    Decimal(0),
                )
                values[day] += max(v, Decimal(0))
                notes[day].append(f"{isin} at cost")
            continue
        # shortcut: no historical price series, so the price is implied by the orders themselves
        nav = [(orders[i][0], orders[i][2] / orders[i][3]) for i in idx]
        if held and price_live:
            nav.append((today, price_live))
        for day in days:
            u = sum(
                (s * orders[i][3] for s, i in zip(signs, idx, strict=True) if orders[i][0] <= day),
                Decimal(0),
            )
            if u > 0:
                values[day] += u * interpolate(nav, day)
                notes[day].append(f"{isin} order-implied price")
    # stocks have no priced orders: value them at the net cash put into them (shortcut)
    for day in days:
        stock = -sum(
            (
                a
                for d, c, a in cash_rows
                if d <= day and "@" in c and any(h in c for h in STOCK_HINTS)
            ),
            Decimal(0),
        )
        values[day] += max(stock, Decimal(0))
        notes[day].append("stocks at cost")
    live_cash = Decimal(live["myinvestor_cash"])
    return {d: (roll_back(live_cash, cash, d) + values[d], notes[d]) for d in days}


def trading212(downloads: Path, live: dict[str, Any], days: list[date]) -> dict[date, Decimal]:
    rows = []
    for path in downloads.glob("from_*.csv"):
        with path.open() as f:
            rows += [
                (
                    datetime.fromisoformat(r["Time (UTC)"]).date(),
                    r["Action"],
                    Decimal(r["Gross Total"]),
                )
                for r in csv.DictReader(f)
            ]
    out = {}
    for day in days:
        cash = Decimal(0)
        positions = Decimal(0)
        for when, action, amount in rows:
            if when > day:
                continue
            cash += -amount if action == "Market buy" else amount
            positions += amount if action == "Market buy" else 0  # shortcut: positions at cost
        out[day] = cash + positions
    out[date.fromisoformat(live["today"])] = Decimal(live["t212_cash"]) + Decimal(
        live["t212_positions_eur"]
    )
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--downloads", type=Path, required=True)
    parser.add_argument("--live", type=Path, required=True)
    args = parser.parse_args()
    live = json.loads(args.live.read_text())
    today = date.fromisoformat(live["today"])
    days = month_ends(FIRST, today)
    mi = myinvestor(args.downloads, live, [*days, today])
    t212 = trading212(args.downloads, live, days)
    bb = bbva(next(args.downloads.glob("*movimientos.xlsx")))
    sa = santander(next(args.downloads.glob("transactions_*.xls")))
    points: list[dict[str, Any]] = []
    for day in [*days, today]:
        by_provider = {
            "myinvestor": mi[day][0],
            "trading212": t212[day],
            "bbva": balance_on(bb, day),
            "santander": balance_on(sa, day),
        }
        points.append(
            {
                "day": day.isoformat(),
                "by_provider": {
                    k: str(v.quantize(Decimal("0.01"))) for k, v in by_provider.items()
                },
                "approximated": sorted(set(mi[day][1])),
            }
        )
    # today is already a real daily snapshot: compare with it, do not backfill it
    check = points.pop()
    total = sum((Decimal(v) for v in check["by_provider"].values()), Decimal(0))
    print(f"reconstructed {today}: {total} (compare with the live total)", file=sys.stderr)
    json.dump(points, sys.stdout, indent=1)


if __name__ == "__main__":
    main()
