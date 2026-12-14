import { ratio, sumDecimals } from "@/lib/decimal";
import type { Position } from "@/lib/api/generated";

/** A slice of a split: its EUR value and its share (decimal fraction) of the whole. */
export type MixPart = { key: string; value: string; weight: string };

/** Allocation row as the summary reports it. */
export type AllocationRow = {
  asset_class: string;
  value: { amount: string; currency: string };
  weight: string;
};

/**
 * Allocation by asset class where cash is folded into renta fija (it is shown that way, even at
 * 0 % interest). Biggest first. Values keep the currency of the first row of each class.
 *
 * @param rows - `summary.allocation`.
 */
export function allocationWithCashAsFixedIncome(
  rows: readonly AllocationRow[],
): readonly {
  key: string;
  value: AllocationRow["value"];
  weight: string;
}[] {
  const groups = new Map<string, AllocationRow[]>();
  for (const r of rows) {
    const key = r.asset_class === "cash" ? "fixed-income" : r.asset_class;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups]
    .map(([key, rs]) => ({
      key,
      value: {
        amount: sumDecimals(rs.map((r) => r.value.amount)),
        currency: rs[0]?.value.currency ?? "EUR",
      },
      weight: sumDecimals(rs.map((r) => r.weight)),
    }))
    .sort((a, b) => Number(b.weight) - Number(a.weight)); // ordering only
}

/**
 * Every position grouped by instrument kind (stocks, ETFs, funds, other), biggest first, with
 * its share of the total. Unlike {@link mixByKind} it counts all asset classes; cash is left out
 * unless `cashEur` is given, in which case it is one more part with key `cash`.
 *
 * @param positions - Every position of the portfolio.
 * @param cashEur - Cash balance in EUR as a decimal string, to include it as its own part.
 */
export function valueByKind(
  positions: readonly Position[],
  cashEur?: string,
): readonly MixPart[] {
  const total = sumDecimals([
    ...positions.map((p) => p.value_eur.amount),
    ...(cashEur ? [cashEur] : []),
  ]);
  const kinds = [...new Set(positions.map((p) => p.instrument.kind))];
  const parts: { key: string; amounts: string[] }[] = kinds.map((key) => ({
    key,
    amounts: positions
      .filter((p) => p.instrument.kind === key)
      .map((p) => p.value_eur.amount),
  }));
  if (cashEur && Number(cashEur) > 0)
    parts.push({ key: "cash", amounts: [cashEur] });
  return parts
    .map(({ key, amounts }) => {
      const value = sumDecimals(amounts);
      return { key, value, weight: ratio(value, total) };
    })
    .sort((a, b) => Number(b.weight) - Number(a.weight)); // ordering only
}
