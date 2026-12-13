import { ratio, sumDecimals } from "@/lib/decimal";
import type { Position } from "@/lib/api/generated";

/** Stable key of a position row. */
export function positionKey(p: Position): string {
  return `${p.account_id}-${p.instrument.isin ?? p.instrument.symbol}`;
}

/** The weights shown next to a position, as decimal fractions. */
export type Weights = {
  /** Share of the whole portfolio (as the backend reports it). */
  portfolio: string;
  /** Share of all positions with the same asset class (renta variable, renta fija…). */
  inClass: string;
  /** Share of the positions with the same asset class and the same kind (stocks, ETFs…). */
  inKind: string;
};

/**
 * Weights of every position relative to its asset class and to its
 * class + kind. Always computed over the whole portfolio, never over a filtered
 * view, so a weight does not change when the user filters.
 *
 * @param all - Every position of the portfolio.
 */
export function computeWeights(
  all: readonly Position[],
): ReadonlyMap<string, Weights> {
  const sums = (key: (p: Position) => string): Map<string, string> => {
    const groups = new Map<string, string[]>();
    for (const p of all) {
      const k = key(p);
      groups.set(k, [...(groups.get(k) ?? []), p.value_eur.amount]);
    }
    return new Map([...groups].map(([k, v]) => [k, sumDecimals(v)]));
  };
  const classKey = (p: Position): string => p.instrument.asset_class;
  const kindKey = (p: Position): string =>
    `${p.instrument.asset_class}/${p.instrument.kind}`;
  const byClass = sums(classKey);
  const byKind = sums(kindKey);
  return new Map(
    all.map((p) => [
      positionKey(p),
      {
        portfolio: p.weight,
        inClass: ratio(p.value_eur.amount, byClass.get(classKey(p)) ?? "0"),
        inKind: ratio(p.value_eur.amount, byKind.get(kindKey(p)) ?? "0"),
      },
    ]),
  );
}
