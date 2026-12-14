import { ratio, sumDecimals } from "@/lib/decimal";
import type { Position } from "@/lib/api/generated";

/** Asset classes that make up the variable / fixed income split. */
export const MIX_CLASSES = ["equity", "fixed-income"] as const;

/** A slice of the mix: its EUR value and its share (decimal fraction) of the whole mix. */
export type MixPart = { key: string; value: string; weight: string };

/** A class with its split by instrument kind (and cash, which counts as renta fija). */
export type MixGroup = MixPart & { children: readonly MixPart[] };

/**
 * Renta variable and renta fija split by instrument kind (acciones, ETFs, fondos…). Cash counts
 * as renta fija, as its own child `cash`, even when it earns 0 %. Every weight is a fraction of
 * the total of both classes, so the outer ring of a nested pie lines up with its inner slice.
 * Empty groups and parts are left out; biggest first.
 *
 * @param positions - Every position of the portfolio.
 * @param cashEur - Cash balance in EUR as a decimal string.
 */
export function mixByKind(
  positions: readonly Position[],
  cashEur = "0",
): readonly MixGroup[] {
  const inMix = positions.filter((p) =>
    (MIX_CLASSES as readonly string[]).includes(p.instrument.asset_class),
  );
  const total = sumDecimals([...inMix.map((p) => p.value_eur.amount), cashEur]);
  const part = (key: string, amounts: readonly string[]): MixPart => {
    const value = sumDecimals(amounts);
    return { key, value, weight: ratio(value, total) };
  };
  const bigger = (a: MixPart, b: MixPart): number =>
    Number(b.weight) - Number(a.weight); // ordering only, not money maths
  return MIX_CLASSES.map((cls) => {
    const rows = inMix.filter((p) => p.instrument.asset_class === cls);
    const kinds = [...new Set(rows.map((p) => p.instrument.kind))];
    const parts = kinds.map((k) =>
      part(
        k,
        rows
          .filter((p) => p.instrument.kind === k)
          .map((p) => p.value_eur.amount),
      ),
    );
    if (cls === "fixed-income" && Number(cashEur) > 0)
      parts.push(part("cash", [cashEur]));
    return {
      ...part(
        cls,
        parts.map((x) => x.value),
      ),
      children: parts.sort(bigger),
    };
  })
    .filter((g) => g.children.length > 0)
    .sort(bigger);
}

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
 * its share of the total. Unlike {@link mixByKind} it counts all asset classes and no cash.
 *
 * @param positions - Every position of the portfolio.
 */
export function valueByKind(
  positions: readonly Position[],
): readonly MixPart[] {
  const total = sumDecimals(positions.map((p) => p.value_eur.amount));
  const kinds = [...new Set(positions.map((p) => p.instrument.kind))];
  return kinds
    .map((key) => {
      const value = sumDecimals(
        positions
          .filter((p) => p.instrument.kind === key)
          .map((p) => p.value_eur.amount),
      );
      return { key, value, weight: ratio(value, total) };
    })
    .sort((a, b) => Number(b.weight) - Number(a.weight)); // ordering only
}
