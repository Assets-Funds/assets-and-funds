import { formatMoney, maskMoney, type Locale } from "@/lib/format";
import type { Money } from "@/lib/api/generated";

/**
 * Renders a money amount. Every amount in the app goes through here so privacy mode
 * can mask it in one place.
 *
 * @param hidden - When true, shows a mask instead of the figure (and in `aria-label`).
 */
export function Amount({
  value,
  locale,
  hidden = false,
}: {
  value: Money;
  locale: Locale;
  hidden?: boolean;
}): React.JSX.Element {
  return (
    // the key remounts the span when privacy flips, so the figure fades in instead of snapping
    <span
      key={hidden ? "masked" : "shown"}
      className="privacy-fade whitespace-nowrap tabular-nums"
    >
      {hidden
        ? maskMoney(value.currency, locale)
        : formatMoney(value.amount, value.currency, locale)}
    </span>
  );
}
