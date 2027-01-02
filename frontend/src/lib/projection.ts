import type { Money, SimulationYear } from "@/lib/api/generated";

/** Money of the start date (`real`) or of each projected year (`nominal`). */
export type PriceBasis = "real" | "nominal";

/**
 * The three scenarios of one year, as the backend computed them in the chosen money.
 *
 * @param year - One year of the projection.
 * @param basis - Which money to read.
 * @returns P10 as `low`, P50 as `mid` and P90 as `high`.
 */
export function pickScenarios(
  year: SimulationYear,
  basis: PriceBasis,
): { low: Money; mid: Money; high: Money } {
  return basis === "real"
    ? { low: year.real_p10, mid: year.real_p50, high: year.real_p90 }
    : { low: year.p10, mid: year.p50, high: year.p90 };
}

/**
 * Calendar year of a projected year. It reads the text, so server and browser cannot disagree.
 *
 * @param asOf - ISO 8601 moment of the data.
 * @param year - Years after the start; 0 is the opening.
 * @returns The calendar year.
 */
export function yearLabel(asOf: string, year: number): number {
  return Number(asOf.slice(0, 4)) + year;
}

/**
 * Whole months from one calendar date to another. It reads the text, like {@link yearLabel}.
 *
 * @param from - ISO 8601 date or moment.
 * @param to - ISO 8601 date.
 */
export function monthsBetween(from: string, to: string): number {
  const months = (date: string): number =>
    Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  return months(to) - months(from);
}

/**
 * Month in which a projected year ends: the run starts in the month of the data.
 *
 * @param asOf - ISO 8601 moment of the data.
 * @param year - Years after the start.
 * @returns The first day of that month, `YYYY-MM-01`.
 */
export function yearEndMonth(asOf: string, year: number): string {
  return `${yearLabel(asOf, year)}-${asOf.slice(5, 7)}-01`;
}
