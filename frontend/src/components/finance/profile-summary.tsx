import { ArrowRight } from "lucide-react";
import Link from "next/link";
import {
  Figure,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import { ReviewLink } from "@/components/finance/review-link";
import { Badge } from "@/components/ui/badge";
import { monthlySavings } from "@/lib/simulation";

/**
 * What the simulation takes from the profile, and the rows that wait for review.
 *
 * @param net - Yearly take-home pay, `null` when unknown or not read.
 * @param spending - Yearly spending, `null` when unknown or not read.
 * @param review - Rows to review; the list is left out when there are none.
 */
export function ProfileSummary({
  net,
  spending,
  review,
  className = "",
  ctx,
}: {
  net: string | null;
  spending: string | null;
  review: readonly { key: string; name: string }[];
  className?: string;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t } = ctx;
  const figures = [
    ["netIncome", net, "perYear"],
    ["spending", spending, "perYear"],
    ["savings", monthlySavings(net, spending), "perMonth"],
  ] as const;
  return (
    <section
      aria-labelledby="summary-title"
      className={`bg-muted flex flex-col gap-4 p-4 sm:p-5 ${className}`}
    >
      <h2 id="summary-title" className="text-[13px] font-semibold">
        {t("summary.title")}
      </h2>
      {/* side by side between `sm` and `lg`, the link below when there is no room */}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between lg:contents">
        <dl className="grid grid-cols-3 gap-3 sm:flex sm:flex-wrap sm:gap-x-10 lg:grid lg:grid-cols-2 lg:gap-x-3">
          {figures.map(([name, amount, unit]) => (
            <div
              key={name}
              className={`min-w-0 ${name === "savings" ? "lg:border-border lg:col-span-2 lg:border-t lg:pt-3" : ""}`}
            >
              <dt className="text-muted-foreground text-xs">
                {t(`summary.${name}`)}
              </dt>
              <dd
                className={`mt-0.5 font-serif text-base sm:text-xl lg:text-lg ${name === "savings" ? "lg:text-3xl" : ""}`}
              >
                {amount === null ? (
                  <span className="text-muted-foreground">{ctx.noData}</span>
                ) : (
                  <Figure
                    value={{ amount, currency: "EUR" }}
                    unit={t(`summary.${unit}`)}
                    stacked
                    ctx={ctx}
                  />
                )}
              </dd>
            </div>
          ))}
        </dl>
        <Link
          href="/simulacion"
          className="text-link focus-ring flex w-fit items-center gap-1.5 text-sm font-medium underline-offset-4 hover:underline"
        >
          {t("summary.simulate")}
          <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
      {review.length > 0 && (
        <div className="border-border flex flex-col gap-2 border-t pt-3">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold">
            <Badge variant="warning">{review.length}</Badge>
            {t("summary.review")}
          </h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm lg:flex-col">
            {review.map((row) => (
              <li key={row.key} className="min-w-0">
                <ReviewLink rowKey={row.key}>{row.name}</ReviewLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
