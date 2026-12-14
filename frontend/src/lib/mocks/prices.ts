import type { PriceHistory } from "@/lib/api/generated";

type Span = PriceHistory["range"];

const MIN = 60_000;
const DAY = 86_400_000;

/** Bars and distance between them for each range, as the backend serves them. */
const SHAPE: Record<Span, { bars: number; step: number }> = {
  "1d": { bars: 78, step: 5 * MIN },
  "1w": { bars: 80, step: 30 * MIN },
  "1m": { bars: 22, step: DAY },
  "3m": { bars: 65, step: DAY },
  "6m": { bars: 130, step: DAY },
  "1y": { bars: 260, step: DAY },
  max: { bars: 520, step: 7 * DAY },
};

/** Small seeded PRNG (mulberry32), so a mock series never changes between renders. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic closes of an instrument: a random walk that ends at `last`, so the chart agrees
 * with the price shown in the table.
 *
 * @param isin - Seeds the walk, so every instrument has its own shape.
 * @param span - Range of the series.
 * @param last - Decimal string of the final close.
 * @param currency - ISO 4217 code of the listing.
 * @param now - Moment of the final close, in ms since epoch.
 * @shortcut Mock until the HTTP client is the only one in use.
 */
export function mockPriceHistory(
  isin: string,
  span: Span,
  last: string,
  currency: string,
  now: number,
): PriceHistory {
  const { bars, step } = SHAPE[span];
  const seed = [...`${isin}${span}`].reduce(
    (h, c) => h * 31 + c.charCodeAt(0),
    7,
  );
  const next = rng(seed);
  const rel = [1];
  for (let i = 1; i < bars; i++) {
    const noise =
      (next() + next() + next() - 1.5) * 0.012 * Math.sqrt(step / DAY + 0.05);
    rel.push((rel[i - 1] ?? 1) * (1 + 0.0004 + noise));
  }
  const scale = Number(last) / (rel.at(-1) ?? 1);
  return {
    symbol: isin,
    currency,
    range: span,
    points: rel.map((r, i) => ({
      at: new Date(now - (bars - 1 - i) * step).toISOString(),
      close: (r * scale).toFixed(4),
    })),
  };
}
