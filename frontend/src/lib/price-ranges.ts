import type { PriceHistory } from "@/lib/api/generated";

/** Ranges of the price chart of a position, shortest first. */
export const PRICE_RANGES = [
  "1d",
  "1w",
  "1m",
  "3m",
  "6m",
  "1y",
  "max",
] as const satisfies readonly PriceHistory["range"][];

export type PriceRange = (typeof PRICE_RANGES)[number];

/**
 * Shape of a moment on the chart: a time of day for the short ranges, a date for the middle
 * ones and month and year when the series spans years.
 *
 * @param range - Range being shown.
 */
export function momentFormat(range: PriceRange): Intl.DateTimeFormatOptions {
  if (range === "1d") return { hour: "2-digit", minute: "2-digit" };
  if (range === "1w")
    return {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    };
  if (range === "max") return { month: "short", year: "numeric" };
  return { day: "numeric", month: "short" };
}
