import type { SimulationResult } from "@/lib/api/generated";
import { formatMoney, type Locale } from "@/lib/format";

/**
 * Private figures of a simulation that a privacy-mode page still contains, for tests.
 *
 * @param html - Whole markup, attributes included.
 * @param result - Result the page was rendered from.
 * @param locale - Locale of the page.
 * @returns Every amount (raw or formatted) and age found; empty when nothing leaks.
 */
export function leakedFigures(
  html: string,
  result: SimulationResult,
  locale: Locale,
): string[] {
  const amounts = new Set<string>();
  const collect = (node: unknown): void => {
    if (typeof node !== "object" || node === null) return;
    if ("amount" in node && typeof node.amount === "string")
      amounts.add(node.amount);
    Object.values(node).forEach(collect);
  };
  collect(result.projection);
  const leaked = [...amounts]
    .flatMap((amount) => [amount, formatMoney(amount, "EUR", locale)])
    .filter((text) => html.includes(text));
  const { opening_age: age, horizon } = result;
  // as whole numbers, so an age does not match inside a longer one or a chart coordinate
  const ages = age === null ? [] : [age, age + horizon];
  return [
    ...leaked,
    ...ages
      .map(String)
      .filter((n) => new RegExp(`(?<![\\w.])${n}(?!\\.?\\w)`).test(html)),
  ];
}
