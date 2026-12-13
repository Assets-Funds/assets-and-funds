import { compareDecimal } from "@/lib/decimal";
import type { Locale } from "@/lib/format";

/** How a column compares: `text` alphabetically, `number` by decimal value, `date` by ISO instant. */
export type SortColumn<T> = {
  kind: "text" | "number" | "date";
  get: (row: T) => string | null;
};

/**
 * Sorts rows by a column. `order` is the field name, ascending, or `-field`,
 * descending. Rows without a value always go last.
 *
 * @param rows - Rows to sort (not mutated).
 * @param order - `field` or `-field`; an unknown field keeps the order.
 * @param columns - How to read and compare each field.
 * @param locale - Active locale, for alphabetical order.
 */
export function sortRows<T>(
  rows: readonly T[],
  order: string,
  columns: Readonly<Record<string, SortColumn<T>>>,
  locale: Locale,
): T[] {
  const desc = order.startsWith("-");
  const column = columns[desc ? order.slice(1) : order];
  if (!column) return [...rows];
  const compare = (a: string, b: string): number =>
    column.kind === "number"
      ? compareDecimal(a, b)
      : column.kind === "text"
        ? a.localeCompare(b, locale)
        : a < b
          ? -1
          : a > b
            ? 1
            : 0;
  return [...rows].sort((x, y) => {
    const a = column.get(x);
    const b = column.get(y);
    if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
    return desc ? compare(b, a) : compare(a, b);
  });
}
