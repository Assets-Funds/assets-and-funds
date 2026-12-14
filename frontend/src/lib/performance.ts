import { ratio, sumDecimals } from "@/lib/decimal";

/** One day of the portfolio value: ISO date and a decimal-string amount. */
export type PerformancePoint = { date: string; value: string };

/** Selectable ranges of the performance chart. */
export const RANGES = ["1w", "1m", "3m", "6m", "1y", "all"] as const;
export type PerformanceRange = (typeof RANGES)[number];

const DAYS = { "1w": 7, "1m": 30, "3m": 90, "6m": 180, "1y": 365 } as const;

/** Visible value interval of the Y axis. */
export type Domain = { min: number; max: number };

/**
 * Keeps the last `range` of days, plus the day before so the first one has a start value.
 *
 * @param points - Series, oldest first; daily or sparser.
 */
export function sliceRange(
  points: readonly PerformancePoint[],
  range: PerformanceRange,
): readonly PerformancePoint[] {
  const last = points.at(-1);
  if (range === "all" || !last) return points;
  // by date, not by count: a sparse series (month-ends) must not stretch a short range
  const cutoff = new Date(
    Date.parse(`${last.date}T00:00:00Z`) - DAYS[range] * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);
  const inRange = points.filter((p) => p.date >= cutoff);
  return inRange.length > 1 ? inRange : points.slice(-2);
}

/** Cubic ease in and out, `t` from 0 to 1. */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Index of the day the line tip has reached.
 *
 * @param pos - Fractional index of the tip, `0` to `count - 1`.
 */
export function dayIndex(pos: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.floor(pos + 1e-9)));
}

/** Value of the line at a fractional index (linear between two days). */
export function interpolate(values: readonly number[], pos: number): number {
  const i = Math.min(values.length - 1, Math.max(0, Math.floor(pos)));
  const a = values[i] ?? 0;
  const b = values[Math.min(values.length - 1, i + 1)] ?? a;
  return a + (b - a) * (pos - i);
}

/**
 * Y interval that fits the days revealed so far, with some air and a minimum span
 * (5 % of the first value) so the first days do not fill the whole height.
 */
export function revealedDomain(values: readonly number[], pos: number): Domain {
  const shown = values.slice(0, Math.ceil(pos) + 1);
  const lo = Math.min(...shown);
  const hi = Math.max(...shown);
  const half = Math.max(hi - lo, (values[0] ?? 1) * 0.05) / 2;
  const mid = (lo + hi) / 2;
  return { min: mid - half * 1.16, max: mid + half * 1.16 };
}

/** Moves `current` towards `target` with an exponential ease (`tau` in ms). */
export function smoothDomain(
  current: Domain,
  target: Domain,
  dtMs: number,
  tau = 300,
): Domain {
  const k = 1 - Math.exp(-dtMs / tau);
  return {
    min: current.min + (target.min - current.min) * k,
    max: current.max + (target.max - current.max) * k,
  };
}

/** True when two domains differ by less than `eps` of their span. */
export function domainsClose(a: Domain, b: Domain, eps = 0.002): boolean {
  const span = b.max - b.min;
  return (
    Math.abs(a.min - b.min) < span * eps && Math.abs(a.max - b.max) < span * eps
  );
}

/** Round tick values (1, 2, 2.5, 5 × 10ⁿ steps) inside a domain, about `target` of them. */
export function niceTicks({ min, max }: Domain, target = 5): number[] {
  const raw = (max - min) / Math.max(1, target - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10] as const).find((m) => m * mag >= raw)! * mag; // 10 always matches
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step)
    ticks.push(Number(v.toFixed(6)));
  return ticks;
}

/**
 * Change between two amounts in exact decimal arithmetic.
 *
 * @returns The difference and its fraction of `from` (`null` when `from` is zero).
 */
export function change(
  from: string,
  to: string,
): { amount: string; percent: string | null } {
  const amount = sumDecimals([to, `-${from}`]);
  return { amount, percent: Number(from) === 0 ? null : ratio(amount, from) };
}
