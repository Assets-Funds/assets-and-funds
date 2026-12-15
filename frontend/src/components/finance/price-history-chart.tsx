"use client";

import { useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SmaChart } from "@/components/ui/sma-chart";
import type { PriceHistory } from "@/lib/api/generated";
import type { Locale } from "@/lib/format";
import {
  momentFormat,
  PRICE_RANGES,
  type PriceRange,
} from "@/lib/price-ranges";

/** Texts of the chart, already translated by the server. `{name}` and `{window}` are placeholders. */
export type PriceHistoryLabels = {
  rangeGroup: string;
  ranges: Record<PriceRange, string>;
  windows: Record<PriceRange, string>;
  loading: string;
  unavailable: string;
  summary: string;
};

type State =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; history: PriceHistory };

const LOADING: State = { status: "loading" };

/**
 * Price chart of one instrument with its range selector, fetched when the details open.
 * A range already loaded is not asked for again.
 *
 * @param isin - Instrument to chart.
 * @param name - Name shown above the price.
 * @param locale - Active locale, for money and dates.
 * @param hidden - Privacy mode: masks every price and the axis, keeps the curve.
 * @param hiddenLabel - Accessible text of a masked figure.
 */
export function PriceHistoryChart({
  isin,
  name,
  locale,
  labels,
  hidden = false,
  hiddenLabel,
}: {
  isin: string;
  name: string;
  locale: Locale;
  labels: PriceHistoryLabels;
  hidden?: boolean;
  hiddenLabel: string;
}): React.JSX.Element {
  const [range, setRange] = useState<PriceRange>("1y");
  const [loaded, setLoaded] = useState<Partial<Record<PriceRange, State>>>({});
  const state: State = loaded[range] ?? LOADING;

  useEffect(() => {
    if (loaded[range]) return;
    const abort = new AbortController();
    fetch(`/api/prices/${encodeURIComponent(isin)}?range=${range}`, {
      signal: abort.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as PriceHistory;
      })
      .then((history) => {
        setLoaded((l) => ({ ...l, [range]: { status: "ready", history } }));
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setLoaded((l) => ({ ...l, [range]: { status: "failed" } }));
      });
    return () => {
      abort.abort();
    };
  }, [isin, range, loaded]);

  const series = useMemo(
    () =>
      state.status === "ready"
        ? {
            prices: state.history.points.map((p) => Number(p.close)),
            times: state.history.points.map((p) => Date.parse(p.at)),
          }
        : null,
    [state],
  );
  const format = useMemo(() => {
    const f = new Intl.DateTimeFormat(locale, momentFormat(range));
    return (ms: number) => f.format(ms);
  }, [locale, range]);

  return (
    <div className="w-full">
      <div
        role="group"
        aria-label={labels.rangeGroup}
        className="mb-3 flex items-center gap-1"
      >
        {PRICE_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={r === range}
            onClick={() => {
              setRange(r);
            }}
            className={`focus-visible:outline-ring h-7 border-b-2 px-2 text-xs outline-offset-2 transition-colors focus-visible:outline-2 ${
              r === range
                ? "border-primary text-foreground font-medium"
                : "text-muted-foreground hover:text-foreground border-transparent"
            }`}
          >
            {labels.ranges[r]}
          </button>
        ))}
      </div>
      {state.status === "ready" && series && series.prices.length > 0 ? (
        <SmaChart
          className="w-full"
          name={name}
          symbol={state.history.symbol}
          prices={series.prices}
          times={series.times}
          currency={state.history.currency}
          locale={locale}
          hidden={hidden}
          hiddenLabel={hiddenLabel}
          format={format}
          window={labels.windows[range]}
          label={labels.summary
            .replace("{name}", name)
            .replace("{window}", labels.windows[range])}
        />
      ) : state.status === "loading" ? (
        // about the height of the chart, so the card does not jump when the prices arrive
        <div role="status">
          <Skeleton className="h-52 w-full" />
          <span className="sr-only">{labels.loading}</span>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground text-sm">
          {labels.unavailable}
        </p>
      )}
    </div>
  );
}
