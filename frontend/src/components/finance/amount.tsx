import { formatMoney, maskMoney, type Locale } from "@/lib/format";
import type { Money } from "@/lib/api/generated";

/**
 * A privacy-mode stand-in: a fixed run of squares in place of the real one, so the real
 * value is never in the markup. Screen readers get `label` instead of the filler.
 *
 * @param filler - Squares to show; never derived from real data.
 * @param label - Accessible text, e.g. "Hidden amount".
 * @param symbol - Currency symbol shown after the squares, sharp and separated by a no-break space.
 */
export function Masked({
  filler,
  label,
  symbol,
}: {
  filler: string;
  label: string;
  symbol?: string;
}): React.JSX.Element {
  return (
    // the key remounts the span when privacy flips, so the figure fades in instead of snapping
    <span
      key="masked"
      role="img"
      aria-label={label}
      className="privacy-fade whitespace-nowrap tabular-nums"
    >
      <span aria-hidden className="tracking-widest select-none">
        {filler}
      </span>
      {symbol !== undefined && <span aria-hidden>{` ${symbol}`}</span>}
    </span>
  );
}

/**
 * Renders a money amount. Every amount in the app goes through here so privacy mode
 * can mask it in one place.
 *
 * @param hidden - When true, shows squares plus the currency instead of the real one.
 * @param hiddenLabel - Accessible text for the masked figure.
 */
export function Amount({
  value,
  locale,
  hidden = false,
  hiddenLabel,
}: {
  value: Money;
  locale: Locale;
  hidden?: boolean;
  hiddenLabel: string;
}): React.JSX.Element {
  if (hidden) {
    const { filler, symbol } = maskMoney(value.currency, locale);
    return <Masked filler={filler} symbol={symbol} label={hiddenLabel} />;
  }
  return (
    <span key="shown" className="privacy-fade whitespace-nowrap tabular-nums">
      {formatMoney(value.amount, value.currency, locale)}
    </span>
  );
}
