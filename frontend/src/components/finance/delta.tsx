import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { Gain } from "@/lib/api/generated";
import { formatPercent, type Locale } from "@/lib/format";
import { Amount } from "./amount";

/** A gain or loss with sign, icon and colour, so colour is never the only cue. */
export function Delta({
  gain,
  locale,
  hidden = false,
  hiddenLabel,
  stacked = false,
  wrap = false,
}: {
  gain: Gain;
  locale: Locale;
  hidden?: boolean;
  /** Accessible text for the masked amount. */
  hiddenLabel: string;
  /** Amount on a larger first line, percentage smaller underneath. */
  stacked?: boolean;
  /** Lets the percentage drop to a second line when the space is too narrow. */
  wrap?: boolean;
}): React.JSX.Element {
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
        <span className="inline-flex items-center gap-1 text-base font-bold whitespace-nowrap">
          <Icon className="size-4" aria-hidden />
          <Amount
            value={gain.amount}
            locale={locale}
            hidden={hidden}
            hiddenLabel={hiddenLabel}
          />
        </span>
        {gain.percent !== null && (
          <span className="text-sm">{formatPercent(gain.percent, locale)}</span>
        )}
      </span>
    );
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap ${wrap ? "flex-wrap" : ""} ${tone}`}
    >
      <Icon className="size-3.5" aria-hidden />
      <Amount
        value={gain.amount}
        locale={locale}
        hidden={hidden}
        hiddenLabel={hiddenLabel}
      />
      {gain.percent !== null && (
        <span>({formatPercent(gain.percent, locale)})</span>
      )}
    </span>
  );
}
