import { formatMoney, maskMoney, type Locale } from "@/lib/format";
import type { Money } from "@/lib/api/generated";
import { isUnverifiedZero } from "@/lib/decimal";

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
 * @param noData - Set when a source could not be read well: a zero then shows as a dash with
 *   this accessible text.
 * @param signed - Write `+` on positive figures, for variations.
 */
export function Amount({
  value,
  locale,
  hidden = false,
  hiddenLabel,
  noData,
  signed = false,
}: {
  value: Money;
  locale: Locale;
  hidden?: boolean;
  hiddenLabel: string;
  noData?: string;
  signed?: boolean;
}): React.JSX.Element {
  if (noData !== undefined && isUnverifiedZero(value.amount, true)) {
    return (
      <>
        <span aria-hidden>—</span>
        <span className="sr-only">{noData}</span>
      </>
    );
  }
  if (hidden) {
    const { filler, symbol } = maskMoney(value.currency, locale);
    return <Masked filler={filler} symbol={symbol} label={hiddenLabel} />;
  }
  return (
    <span key="shown" className="privacy-fade whitespace-nowrap tabular-nums">
      {formatMoney(value.amount, value.currency, locale, signed)}
    </span>
  );
}
