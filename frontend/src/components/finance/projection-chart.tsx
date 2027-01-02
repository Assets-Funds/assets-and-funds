"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Amount, Masked } from "@/components/finance/amount";
import type { SimulationYear } from "@/lib/api/generated";
import {
  formatCompactMoney,
  formatMoney,
  formatMonth,
  formatShortMonth,
  maskQuantity,
  type Locale,
} from "@/lib/format";
import { nearestIndex, niceTicks, smoothPath } from "@/lib/performance";
import {
  monthsBetween,
  pickScenarios,
  yearLabel,
  type PriceBasis,
} from "@/lib/projection";

const MARGIN = { top: 20, right: 36, bottom: 26, left: 68 } as const;
const TICK_PX = 4;
const LABEL_GAP = 14; // least distance between the labels at the line ends
const SERIES = [
  { key: "high", label: "P90", width: 2, dash: "1 4" },
  { key: "mid", label: "P50", width: 2, dash: undefined },
  { key: "low", label: "P10", width: 1.5, dash: "8 5" },
] as const;

/** What every view of the yearly series needs. */
export type ProjectionProps = {
  years: readonly SimulationYear[];
  asOf: string;
  openingAge: number | null;
  basis: PriceBasis;
  locale: Locale;
  hidden: boolean;
};

/** Keeps the labels, given from top to bottom, apart and above `max`. */
function separate(ys: readonly number[], max: number): number[] {
  const out = ys.reduce<number[]>(
    (done, y) => [...done, Math.max(y, (done.at(-1) ?? -Infinity) + LABEL_GAP)],
    [],
  );
  for (let i = out.length - 1; i >= 0; i--)
    out[i] = Math.min(out[i] ?? 0, (out[i + 1] ?? max + LABEL_GAP) - LABEL_GAP);
  return out;
}

/** The lower edge of the band, drawn from right to left on the same curve as its line. */
function pathBackwards(xs: readonly number[], ys: readonly number[]): string {
  // the curve is the same mirrored, so it is built on -x and mirrored back
  return smoothPath(xs.map((x) => -x).reverse(), [...ys].reverse())
    .replace("M", "L")
    .replace(
      /([ML]|C| )(-?[\d.]+) (-?[\d.]+)/g,
      (_, lead: string, x: string, y: string) =>
        `${lead}${(-Number(x)).toFixed(1)} ${y}`,
    );
}

/**
 * One year of the projection in words: its calendar year, whether it is observed, the age and
 * the three scenarios. The tooltip and the screen-reader text are both this.
 *
 * @param index - Years after the start.
 */
export function YearDetails({
  years,
  index,
  asOf,
  openingAge,
  basis,
  locale,
  hidden,
}: ProjectionProps & { index: number }): React.JSX.Element | null {
  const t = useTranslations("simulation.chart");
  const tr = useTranslations("simulation.result");
  const tp = useTranslations("privacy");
  const year = years[index];
  if (!year) return null;
  const values = pickScenarios(year, basis);
  return (
    <>
      <span className="font-medium">{yearLabel(asOf, year.year)}</span>{" "}
      <span className="text-muted-foreground">
        {t(year.year === 0 ? "observed" : "simulated")}
      </span>{" "}
      {openingAge !== null && (
        <span>
          {t("age")}:{" "}
          {hidden ? (
            <Masked filler={maskQuantity()} label={tr("ageHidden")} />
          ) : (
            tr("ageValue", { age: openingAge + year.year })
          )}{" "}
        </span>
      )}
      {SERIES.map(({ key }) => (
        <span key={key} className="flex justify-between gap-3">
          <span>{tr(key)}: </span>
          <Amount
            value={values[key]}
            locale={locale}
            hidden={hidden}
            hiddenLabel={tp("amountHidden")}
          />
        </span>
      ))}
    </>
  );
}

/**
 * Median wealth and the P10–P90 range over the years, as an SVG read by pointer or keyboard.
 *
 * @param goalMonth - Month of the goal, `YYYY-MM-DD`, marked with a vertical line.
 * @param hidden - Privacy mode: the shape stays, but no amount or age is written to the page.
 */
export function ProjectionChart(
  props: ProjectionProps & { goalMonth?: string },
): React.JSX.Element | null {
  const { years, asOf, basis, locale, hidden, goalMonth } = props;
  const t = useTranslations("simulation.chart");
  const [cursor, setCursor] = useState<number | null>(null);
  const [width, setWidth] = useState(640);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setWidth(Math.max(240, Math.round(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const first = years[0];
  const last = years.at(-1);
  if (!first || !last) return null;
  const end = years.length - 1;
  const points = years.map((y) => pickScenarios(y, basis));
  // numbers only place the lines; every figure shown comes from the decimal strings
  const values = {
    high: points.map((p) => Number(p.high.amount)),
    mid: points.map((p) => Number(p.mid.amount)),
    low: points.map((p) => Number(p.low.amount)),
  };
  const all = [...values.high, ...values.mid, ...values.low];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  // a flat series has no span to draw or to tick
  const air = hi > lo ? (hi - lo) * 0.05 : Math.abs(lo) * 0.05 || 1;
  const domain = { min: lo - air, max: hi + air };

  const height = width < 480 ? 220 : 280;
  const plotW = width - MARGIN.left - MARGIN.right;
  const plotH = height - MARGIN.top - MARGIN.bottom;
  const xOf = (index: number): number => (index / Math.max(1, end)) * plotW;
  const yOf = (v: number): number =>
    plotH - ((v - domain.min) / (domain.max - domain.min)) * plotH;
  const xs = years.map((_, i) => xOf(i));
  const paths = {
    high: smoothPath(xs, values.high.map(yOf)),
    mid: smoothPath(xs, values.mid.map(yOf)),
    low: smoothPath(xs, values.low.map(yOf)),
  };
  const labelYs = separate(
    SERIES.map(({ key }) => yOf(values[key][end] ?? 0)),
    plotH,
  );
  // whole years only: the step never drops below one
  const step = Math.max(1, Math.ceil(end / (width < 480 ? 3 : 5)));
  const xTicks = years.map((_, i) => i).filter((i) => i % step === 0);
  const currency = first.p50.currency;

  const start = points[0];
  const final = points[end];
  if (!start || !final) return null;
  const money = (m: { amount: string; currency: string }): string =>
    formatMoney(m.amount, m.currency, locale);
  const range = {
    startYear: yearLabel(asOf, first.year),
    endYear: yearLabel(asOf, last.year),
    basis,
  };
  const figures = hidden
    ? t("summaryHidden", range)
    : t("summary", {
        ...range,
        first: money(start.mid),
        last: money(final.mid),
        low: money(final.low),
        high: money(final.high),
      });
  const summary = goalMonth
    ? `${figures} ${t("goalSummary", { date: formatMonth(goalMonth, locale, true) })}`
    : figures;
  // in years from the start, like the points; a month outside the series is not drawn
  const goalAt = goalMonth ? monthsBetween(asOf, goalMonth) / 12 : null;

  const moveTo = (e: React.PointerEvent<SVGSVGElement>): void => {
    const x =
      e.clientX - e.currentTarget.getBoundingClientRect().left - MARGIN.left;
    setCursor(
      nearestIndex(
        years.map((_, i) => i),
        (x / plotW) * end,
      ),
    );
  };
  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === "Escape") setCursor(null);
    const step = {
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -years.length,
      End: years.length,
    }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    setCursor(Math.min(end, Math.max(0, (cursor ?? end) + step)));
  };

  return (
    <div className="flex flex-col gap-2">
      {/* the chart shows it; the text is for those who cannot see it */}
      <p className="sr-only">{summary}</p>
      <div ref={wrap} className="relative">
        <svg
          role="img"
          aria-label={summary}
          tabIndex={0}
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          className="focus-ring block touch-pan-y overflow-visible"
          onPointerMove={moveTo}
          onPointerDown={moveTo}
          // a finger leaves as soon as it lifts: only the mouse closes the reading this way
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setCursor(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => setCursor(null)}
        >
          <g transform={`translate(${MARGIN.left} ${MARGIN.top})`}>
            {niceTicks(domain).map((v) => (
              <g key={v}>
                <line
                  x1={0}
                  x2={plotW}
                  y1={yOf(v)}
                  y2={yOf(v)}
                  stroke="var(--border)"
                  strokeOpacity={0.7}
                />
                {!hidden && (
                  <text
                    x={-8}
                    y={yOf(v)}
                    textAnchor="end"
                    dominantBaseline="middle"
                    className="fill-muted-foreground text-xs tabular-nums"
                  >
                    {formatCompactMoney(v, currency, locale)}
                  </text>
                )}
              </g>
            ))}
            {domain.min < 0 && domain.max > 0 && (
              <line
                data-zero
                x1={0}
                x2={plotW}
                y1={yOf(0)}
                y2={yOf(0)}
                stroke="var(--muted-foreground)"
              />
            )}
            <g stroke="var(--muted-foreground)" strokeOpacity={0.6}>
              <line x1={0} x2={plotW} y1={plotH} y2={plotH} />
              {xTicks.map((i) => (
                <line
                  key={i}
                  x1={xOf(i)}
                  x2={xOf(i)}
                  y1={plotH}
                  y2={plotH + TICK_PX}
                />
              ))}
            </g>
            {xTicks.map((i) => (
              <text
                key={i}
                data-year-tick
                x={xOf(i)}
                y={plotH + 18}
                textAnchor={i === 0 ? "start" : i === end ? "end" : "middle"}
                className="fill-muted-foreground text-xs"
              >
                {yearLabel(asOf, years[i]?.year ?? i)}
              </text>
            ))}
            <path
              d={`${paths.high}${pathBackwards(xs, values.low.map(yOf))}Z`}
              fill="var(--chart-1)"
              fillOpacity={0.1}
            />
            {SERIES.map(({ key, label, width: stroke, dash }, i) => (
              <g key={key}>
                <path
                  data-series={label}
                  d={paths[key]}
                  fill="none"
                  stroke="var(--chart-1)"
                  strokeWidth={stroke}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <text
                  data-label={label}
                  x={plotW + 6}
                  y={labelYs[i]}
                  dominantBaseline="middle"
                  className="fill-foreground text-xs"
                >
                  {label}
                </text>
              </g>
            ))}
            <circle
              cx={0}
              cy={yOf(values.mid[0] ?? 0)}
              r={4}
              fill="var(--card)"
              stroke="var(--chart-1)"
              strokeWidth={2}
            />
            <text
              x={6}
              y={yOf(values.mid[0] ?? 0) - 10}
              className="fill-foreground text-xs"
              // the lines start under this label: a halo of the background keeps it readable
              stroke="var(--background)"
              strokeWidth={4}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {t("today")}
            </text>
            {goalMonth && goalAt !== null && goalAt >= 0 && goalAt <= end && (
              <g data-goal>
                <line
                  x1={xOf(goalAt)}
                  x2={xOf(goalAt)}
                  y1={-4}
                  y2={plotH}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="2 3"
                />
                <text
                  // past the middle it reads to the left, so it stays inside the chart
                  x={xOf(goalAt) + (goalAt > end / 2 ? -6 : 6)}
                  y={-8}
                  textAnchor={goalAt > end / 2 ? "end" : "start"}
                  className="fill-muted-foreground text-xs"
                >
                  {t("goal", { date: formatShortMonth(goalMonth, locale) })}
                </text>
              </g>
            )}
            {cursor !== null && (
              <line
                x1={xOf(cursor)}
                x2={xOf(cursor)}
                y1={0}
                y2={plotH}
                stroke="var(--muted-foreground)"
                strokeOpacity={0.7}
              />
            )}
          </g>
        </svg>
        {cursor !== null && (
          <div
            aria-hidden
            className="bg-card pointer-events-none absolute top-2 z-10 flex min-w-44 flex-col gap-0.5 border p-2 text-xs"
            style={{
              left: MARGIN.left + xOf(cursor),
              transform: `translateX(${xOf(cursor) > plotW * 0.5 ? "calc(-100% - 12px)" : "12px"})`,
            }}
          >
            <YearDetails {...props} index={cursor} />
          </div>
        )}
        <div className="sr-only" aria-live="polite">
          {cursor !== null && <YearDetails {...props} index={cursor} />}
        </div>
      </div>
    </div>
  );
}
