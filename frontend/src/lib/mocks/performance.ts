import type { PerformancePoint } from "@/lib/performance";

/** Small seeded PRNG (mulberry32) so the mock series never changes between renders. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer cents as a decimal string, e.g. `123456` becomes `"1234.56"`. */
function fromCents(cents: number): string {
  const s = String(Math.round(cents)).padStart(3, "0");
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
}

/**
 * Deterministic daily portfolio value (~18 months): slight upward drift, realistic noise
 * and a drawdown. The last day equals `endValue` so it matches the summary figure.
 *
 * @param endValue - Decimal string of the last day's value.
 * @param endDate - ISO date of the last day.
 * @param days - Number of days in the series.
 * @param seed - Changes the shape of the curve.
 * @param startValue - When given, the first day equals it too (the curve is bent to fit both ends).
 * @shortcut Mock until the API serves a history endpoint; swap for the generated client then.
 */
export function mockPerformance(
  endValue: string,
  endDate: string,
  days = 548,
  seed = 20260213,
  startValue?: string,
): PerformancePoint[] {
  const next = rng(seed);
  const rel: number[] = [1];
  for (let i = 1; i < days; i++) {
    const shock = i > 330 && i < 360 ? -0.006 : 0; // a month-long drawdown
    const noise = (next() + next() + next() - 1.5) * 0.009;
    rel.push((rel[i - 1] ?? 1) * (1 + 0.00055 + shock + noise));
  }
  if (startValue) {
    // bend the log-curve so it runs from startValue to endValue exactly
    const span = Math.log(Number(endValue) / Number(startValue));
    const lastLog = Math.log(rel[days - 1] ?? 1);
    rel.forEach((r, i) => {
      const f = i / (days - 1);
      rel[i] = Math.exp(Math.log(r) + f * (span - lastLog));
    });
  }
  const scale = startValue
    ? Number(startValue)
    : Number(endValue) / (rel[days - 1] ?? 1);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return rel.map((r, i) => ({
    date: new Date(end - (days - 1 - i) * 86_400_000)
      .toISOString()
      .slice(0, 10),
    value: i === days - 1 ? endValue : fromCents(Math.round(r * scale * 100)),
  }));
}
