import { ratio, sumDecimals } from "@/lib/decimal";
import type { Position } from "@/lib/api/generated";

/** Asset classes that make up the variable / fixed income split. */
export const MIX_CLASSES = ["equity", "fixed-income"] as const;

/** A slice of the mix: its EUR value and its share (decimal fraction) of the whole mix. */
export type MixPart = { key: string; value: string; weight: string };

/** A class with its split by instrument kind. */
export type MixGroup = MixPart & { children: readonly MixPart[] };

/**
 * Renta variable and renta fija positions split by instrument kind (acciones, ETFs, fondos…).
 * Every weight is a fraction of the total of both classes, so the outer ring of a nested pie
 * lines up with its inner slice. Empty groups and kinds are left out; biggest first.
 *
 * @param positions - Every position of the portfolio.
 */
export function mixByKind(positions: readonly Position[]): readonly MixGroup[] {
  const inMix = positions.filter((p) =>
    (MIX_CLASSES as readonly string[]).includes(p.instrument.asset_class),
  );
  const total = sumDecimals(inMix.map((p) => p.value_eur.amount));
  const part = (key: string, rows: readonly Position[]): MixPart => {
    const value = sumDecimals(rows.map((p) => p.value_eur.amount));
    return { key, value, weight: ratio(value, total) };
  };
  const bigger = (a: MixPart, b: MixPart): number =>
    Number(b.weight) - Number(a.weight); // ordering only, not money maths
  return MIX_CLASSES.map((cls) => {
    const rows = inMix.filter((p) => p.instrument.asset_class === cls);
    const kinds = [...new Set(rows.map((p) => p.instrument.kind))];
    return {
      ...part(cls, rows),
      children: kinds
        .map((k) =>
          part(
            k,
            rows.filter((p) => p.instrument.kind === k),
          ),
        )
        .sort(bigger),
    };
  })
    .filter((g) => g.children.length > 0)
    .sort(bigger);
}
