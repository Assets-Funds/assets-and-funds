import { ratio, sumDecimals } from "@/lib/decimal";
import type { Position } from "@/lib/api/generated";

/** Stable key of a position row. */
export function positionKey(p: Position): string {
  return `${p.account_id}-${p.instrument.isin ?? p.instrument.symbol}`;
}

/**
 * Weight of every position relative to its product type (acciones, ETFs, fondos de inversión,
 * otros), as a decimal fraction. Always computed over the whole portfolio, never over a filtered
 * view, so a weight does not change when the user filters.
 *
 * @param all - Every position of the portfolio.
 * @returns Weight by {@link positionKey}.
 */
export function computeKindWeights(
  all: readonly Position[],
): ReadonlyMap<string, string> {
  const groups = new Map<string, string[]>();
  for (const p of all) {
    const k = p.instrument.kind;
    groups.set(k, [...(groups.get(k) ?? []), p.value_eur.amount]);
  }
  const totals = new Map([...groups].map(([k, v]) => [k, sumDecimals(v)]));
  return new Map(
    all.map((p) => [
      positionKey(p),
      ratio(p.value_eur.amount, totals.get(p.instrument.kind) ?? "0"),
    ]),
  );
}
