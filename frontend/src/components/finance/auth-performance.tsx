"use client";

import { PerformancePlot } from "@/components/finance/performance-chart";
import type { Locale } from "@/lib/format";
import { mockPerformance } from "@/lib/mocks/performance";
import { sliceRange } from "@/lib/performance";

/** Made-up year of a portfolio: fixed values and dates, so server and client render the same. */
const SAMPLE = sliceRange(
  mockPerformance("248350.00", "2026-12-13", 400, 7),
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
    <div className="flex w-full flex-col gap-4 p-6 md:p-8">
      <PerformancePlot
        series={SAMPLE}
        locale={locale}
        hidden={false}
        currency="EUR"
        play
        controls={false}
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
        }}
      />
      <p className="text-muted-foreground text-xs">{sample}</p>
    </div>
  );
}
