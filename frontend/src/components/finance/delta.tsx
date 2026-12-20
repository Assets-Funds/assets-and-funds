import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { Gain } from "@/lib/api/generated";
import { formatPercent, type Locale } from "@/lib/format";
import { isUnverifiedZero } from "@/lib/decimal";
import { Amount } from "./amount";

/** A gain or loss with sign, icon and colour, so colour is never the only cue. */
export function Delta({
  gain,
  locale,
  hidden = false,
  hiddenLabel,
  stacked = false,
  split = false,
  noData,
}: {
  gain: Gain;
  locale: Locale;
  hidden?: boolean;
  /** Accessible text for the masked amount. */
  hiddenLabel: string;
  /** Amount on a larger first line, percentage smaller underneath. */
  stacked?: boolean;
  /** Headline figure: the amount on its own line, the percentage in a box underneath. */
  split?: boolean;
  /** Set when a source could not be read well: a zero then shows as a dash with this text. */
  noData?: string;
}): React.JSX.Element {
  if (noData !== undefined && isUnverifiedZero(gain.amount.amount, true))
    return (
      <Amount
        value={gain.amount}
        locale={locale}
        hiddenLabel={hiddenLabel}
        noData={noData}
      />
    );
  const n = Number(gain.amount.amount); // sign only, never used for arithmetic
  const [Icon, tone] =
    n > 0
      ? ([ArrowUpRight, "text-positive"] as const)
      : n < 0
        ? ([ArrowDownRight, "text-negative"] as const)
        : ([ArrowRight, "text-muted-foreground"] as const);
  if (stacked)
    return (
      <span className={`inline-flex flex-col items-end ${tone}`}>
        <span className="inline-flex items-center gap-1 text-base font-semibold whitespace-nowrap">
          <Icon className="size-4" aria-hidden />
          <Amount
            signed
            value={gain.amount}
            locale={locale}
            hidden={hidden}
            hiddenLabel={hiddenLabel}
          />
        </span>
        {gain.percent !== null && (
          <span className="text-sm">
            {formatPercent(gain.percent, locale, true)}
          </span>
        )}
      </span>
    );
  if (split)
    return (
      <span className={`flex flex-col items-start gap-2 ${tone}`}>
        <span className="inline-flex items-center gap-1 text-2xl font-semibold whitespace-nowrap">
          <Icon className="size-5" aria-hidden />
          <Amount
            signed
            value={gain.amount}
            locale={locale}
            hidden={hidden}
            hiddenLabel={hiddenLabel}
          />
        </span>
        {gain.percent !== null && (
          <span className="border border-current/40 px-1.5 text-sm font-medium">
            {formatPercent(gain.percent, locale, true)}
          </span>
        )}
      </span>
    );
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap ${tone}`}
    >
      <Icon className="size-3.5" aria-hidden />
      <Amount
        signed
        value={gain.amount}
        locale={locale}
        hidden={hidden}
        hiddenLabel={hiddenLabel}
      />
      {gain.percent !== null && (
        <span>({formatPercent(gain.percent, locale, true)})</span>
      )}
    </span>
  );
}
