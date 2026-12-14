"use client";

import { PerformancePlot } from "@/components/finance/performance-chart";
import type { Locale } from "@/lib/format";
import { mockPerformance } from "@/lib/mocks/performance";
import { sliceRange } from "@/lib/performance";

/** Made-up year of a portfolio, from 83.629 € to 185.371 €: fixed values and dates, so server and client render the same. */
const SAMPLE = sliceRange(
  mockPerformance("185371.00", "2026-12-13", {
    days: 366,
    seed: 9,
    startValue: "83629.00",
    volatility: 2,
    drawdowns: 3,
  }),
  "1y",
);

/**
 * Welcome animation for the sign-in and sign-up pages: a fictitious portfolio draws itself
 * once on load. Not user data, so privacy mode does not apply.
 */
export function AuthPerformance({
  locale,
  series,
  sample,
  summary,
}: {
  locale: Locale;
  series: string;
  sample: string;
  summary: string;
}): React.JSX.Element {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <PerformancePlot
        series={SAMPLE}
        locale={locale}
        hidden={false}
        currency="EUR"
        play
        controls={false}
        duration={10_000}
        onReplay={() => undefined}
        labels={{
          title: "",
          rangeGroup: "",
          ranges: { "1w": "", "1m": "", "3m": "", "6m": "", "1y": "", all: "" },
          series,
          pause: "",
          play: "",
          replay: "",
          summary,
          summaryHidden: summary,
          hiddenAmount: "",
        }}
      />
      <p className="text-muted-foreground text-xs">{sample}</p>
    </div>
  );
}
