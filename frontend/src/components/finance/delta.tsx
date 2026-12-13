import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { Gain } from "@/lib/api/generated";
import { formatPercent, type Locale } from "@/lib/format";
import { Amount } from "./amount";

/** A gain or loss with sign, icon and colour, so colour is never the only cue. */
export function Delta({
  gain,
  locale,
  hidden = false,
}: {
  gain: Gain;
  locale: Locale;
  hidden?: boolean;
}): React.JSX.Element {
  const n = Number(gain.amount.amount); // sign only, never used for arithmetic
  const [Icon, tone] =
    n > 0
      ? ([ArrowUpRight, "text-positive"] as const)
      : n < 0
        ? ([ArrowDownRight, "text-negative"] as const)
        : ([ArrowRight, "text-muted-foreground"] as const);
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap ${tone}`}
    >
      <Icon className="size-3.5" aria-hidden />
      <Amount value={gain.amount} locale={locale} hidden={hidden} />
      {gain.percent !== null && (
        <span>({formatPercent(gain.percent, locale)})</span>
      )}
    </span>
  );
}
