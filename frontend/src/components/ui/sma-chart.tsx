"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";

import { cn } from "@/lib/utils";
import { AxisTag } from "@/components/ui/chart-overlay";
import { LiveFigure } from "@/components/ui/live-figure";
import { Masked } from "@/components/finance/amount";
import { maskMoney, type Locale } from "@/lib/format";

/* Price line with its 20 and 50 value moving averages.
   · an n value average at a point = the mean of that close and the n − 1 before it (fewer near the
     start of the series)
   · change = the shown close − the first close of the range; percent = change ÷ that close
   The plot is drawn at the measured width, so text keeps its size on narrow screens. */

const EASE = [0.16, 1, 0.3, 1] as const;
const GREEN = "var(--chart-up)";
const RED = "var(--chart-down)";
const MUTED = "var(--muted-foreground)";

/* Adapted for Assets & Funds: closes come with their timestamps (any interval), the money is
   formatted with the visitor's locale and the listing currency, and the change is measured
   over the whole shown range instead of 30 bars. Texts arrive translated through props. */
/** width before the box is measured (server render) */
const DEFAULT_WIDTH = 440;
const H = 200;
const PAD = { r: 76, b: 22 };
/** how many dates along the foot */
const FOOT = 4;
const money = (
  locale: string,
  currency: string,
  digits?: number,
  signDisplay: "auto" | "exceptZero" = "auto",
) =>
  new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    useGrouping: "always",
    signDisplay,
    ...(digits === undefined
      ? {}
      : { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  });

/** value at `i`; the index is always inside the series, `0` only satisfies the checker */
const at = (a: readonly number[], i: number) => a[i] ?? 0;

const smaOf = (data: number[], win: number) =>
  data.map((_, i) => {
    const from = Math.max(0, i - win + 1);
    const slice = data.slice(from, i + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  });

type Key = "fast" | "slow";
/** the two overlays: label, trailing window in bars, its own hue (categorical order) */
const AVERAGES: { key: Key; label: string; win: number; hue: string }[] = [
  { key: "fast", label: "20 SMA", win: 20, hue: "var(--chart-1)" },
  { key: "slow", label: "50 SMA", win: 50, hue: "var(--chart-5)" },
];

export interface SmaChartProps {
  /** ticker, on the right of the header's label row */
  symbol?: string;
  /** company name, on the left of the header's label row */
  name?: string;
  /** closes, oldest → latest (the two SMAs derive from it) */
  prices: number[];
  /** when each close happened, ms since epoch, same length as `prices` */
  times: number[];
  /** ISO 4217 code of the listing and BCP 47 locale of the figures */
  currency: string;
  locale: Locale;
  /** how a moment reads along the foot and when scrubbing (a time for short ranges, a date for long) */
  format: (ms: number) => string;
  /** name of the shown range, printed after the change ("1 month") */
  window: string;
  /** accessible description of the whole chart; `{start}`, `{end}` and `{change}` are filled in */
  label: string;
  /** privacy mode: masks every price and the axis, keeps the curve and the percentage */
  hidden?: boolean;
  /** accessible text of a masked figure */
  hiddenLabel: string;
  className?: string;
}

/**
 * Moving-average chart: one price line with its fast and slow (dashed) averages and price ticks
 * on the right edge. Pointing at it, or the arrow, Home and End keys, reads one point into the
 * header and the legend; pointing at an average in the legend picks it out.
 */
export function SmaChart({
  symbol = "",
  name = "",
  prices,
  times,
  currency,
  locale,
  format,
  window,
  label,
  hidden = false,
  hiddenLabel,
  className,
}: SmaChartProps) {
  const reduced = useReducedMotion();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [hot, setHot] = useState<Key | null>(null);
  const uid = useId().replace(/:/g, "");
  /* the entrance plays once, when a third of the chart is in view; reduced motion lands at once */
  const rootRef = useRef<HTMLDivElement>(null);
  const seen = useInView(rootRef, { once: true, amount: 0.3 });
  const play = !!reduced || seen;
  /** a change of data glides between the two states */
  const morph = reduced ? { duration: 0 } : { duration: 0.35, ease: EASE };

  const [W, setWidth] = useState(DEFAULT_WIDTH);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(([e]) => {
      if (e) setWidth(Math.max(240, Math.round(e.contentRect.width)));
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const fmt = useMemo(() => money(locale, currency), [locale, currency]);
  const { n, price, avg, min, max, x, y, path } = useMemo(() => {
    const price = prices.length ? prices : [0];
    const n = price.length;
    const avg: Record<Key, number[]> = {
      fast: smaOf(price, AVERAGES[0]?.win ?? 20),
      slow: smaOf(price, AVERAGES[1]?.win ?? 50),
    };
    const all = [...price, ...avg.fast, ...avg.slow];
    const min = Math.min(...all);
    const max = Math.max(...all);
    const x = (i: number) => (i / Math.max(1, n - 1)) * (W - PAD.r);
    const y = (v: number) =>
      8 + (1 - (v - min) / (max - min || 1)) * (H - PAD.b - 16);
    const path = (d: number[]) =>
      d
        .map(
          (v, i) =>
            `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`,
        )
        .join(" ");
    return { n, price, avg, min, max, x, y, path };
  }, [prices, W]);

  const shown = hover ?? n - 1;
  /* the change in the header: the shown close against the first close of the range */
  const base = at(price, 0);
  const change = at(price, shown) - base;
  const hue = change > 0 ? GREEN : change < 0 ? RED : MUTED;
  const percent = new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  });
  const signed = money(locale, currency, undefined, "exceptZero");
  /* the text summary always describes the whole range, whatever point is being read */
  const last = at(price, n - 1);
  const summary = label
    .replace("{start}", hidden ? hiddenLabel : fmt.format(base))
    .replace("{end}", hidden ? hiddenLabel : fmt.format(last))
    .replace("{change}", percent.format((last - base) / (base || 1)));
  const mask = maskMoney(currency, locale);
  const axis = money(locale, currency, max - min < 5 ? 2 : 0);

  const onMove = (e: React.PointerEvent) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(
      Math.max(0, Math.min(n - 1, Math.round((px / (W - PAD.r)) * (n - 1)))),
    );
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setHover(null);
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n }[e.key];
    if (!step) return;
    e.preventDefault();
    setHover(Math.max(0, Math.min(n - 1, shown + step)));
  };

  const fade = reduced ? "none" : "opacity 160ms, stroke 160ms";
  const when = (i: number) => format(times[i] ?? 0);
  const foot = Array.from({ length: FOOT }, (_, k) =>
    Math.round((k / (FOOT - 1)) * (n - 1)),
  );
  const ticks = [0.15, 0.5, 0.85].map((f) => max - f * (max - min));
  const tagY =
    hover == null
      ? 0
      : Math.max(16, Math.min(H - PAD.b - 8, y(at(price, hover))));

  return (
    <div
      ref={rootRef}
      className={cn("w-[440px] max-w-full tabular-nums", className)}
    >
      {/* the header, three tiers (spec 14.1): name and symbol, the price, then its change and window */}
      <div className="mb-3 flex items-baseline justify-between text-[13px]">
        <span className="text-muted-foreground truncate">{name}</span>
        <span className="text-foreground shrink-0 pl-3 font-medium">
          {symbol}
        </span>
      </div>
      {/* the readout swaps only when a scrub starts or ends; while scrubbing it follows the pointer in place */}
      <div role="status">
        <LiveFigure intent={hover == null ? null : "scrub"}>
          <p className="text-foreground m-0 text-2xl leading-none font-semibold">
            {hidden ? (
              <Masked
                filler={mask.filler}
                symbol={mask.symbol}
                label={hiddenLabel}
              />
            ) : (
              fmt.format(at(price, shown))
            )}
          </p>
          <p
            className="mt-2 mb-0 flex items-baseline gap-2 text-[13px] font-medium"
            style={{ color: hue }}
          >
            <span>
              {hidden ? null : <>{signed.format(change)} · </>}
              {percent.format(change / (base || 1))}
            </span>
            <span className="text-muted-foreground font-normal">
              {hover == null ? window : when(hover)}
            </span>
          </p>
        </LiveFigure>
      </div>

      {/* the legend (spec 14.3): a line in each average's hue, its name and its value at the shown day */}
      <div
        className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1"
        onPointerLeave={() => setHot(null)}
      >
        {AVERAGES.map((a) => (
          <button
            key={a.key}
            type="button"
            aria-label={
              hidden
                ? a.label
                : `${a.label} ${fmt.format(at(avg[a.key], shown))}`
            }
            onPointerEnter={() => setHot(a.key)}
            onFocus={() => setHot(a.key)}
            onBlur={() => setHot(null)}
            className={cn(
              "text-muted-foreground focus-ring -mx-1 flex cursor-default items-center gap-1.5 px-1 text-[11px] transition-opacity duration-200 motion-reduce:transition-none",
              hot !== null && hot !== a.key && "opacity-35",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "w-3 shrink-0 border-t-2",
                a.key === "slow" && "border-dashed",
              )}
              style={{ borderColor: a.hue }}
            />
            {a.label}
            {hidden ? (
              <Masked filler={mask.filler} label={hiddenLabel} />
            ) : (
              <span className="text-foreground inline-block font-medium">
                {fmt.format(at(avg[a.key], shown))}
              </span>
            )}
          </button>
        ))}
      </div>

      <svg
        ref={svgRef}
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="focus-ring mt-3 block h-auto w-full cursor-crosshair touch-none"
        role="img"
        aria-label={summary}
        tabIndex={0}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setHover(null)}
      >
        <defs>
          {/* all three lines sweep in left to right, a few px wider than the plot for the round caps */}
          <clipPath id={`${uid}-reveal`}>
            <motion.rect
              x={-4}
              y={0}
              height={H}
              initial={reduced ? false : { width: 0 }}
              animate={{ width: play ? W - PAD.r + 8 : 0 }}
              transition={
                reduced ? { duration: 0 } : { duration: 0.9, ease: EASE }
              }
            />
          </clipPath>
        </defs>

        {/* right-edge price ticks; new data glides each line and its figure, which steps aside under the pointed tag */}
        {ticks.map((v, i) => (
          <g
            key={i}
            style={{
              opacity: hover != null && Math.abs(y(v) - tagY) < 12 ? 0 : 1,
              transition: fade,
            }}
          >
            <motion.line
              x1={0}
              x2={W - PAD.r}
              stroke="var(--foreground)"
              strokeOpacity={0.05}
              strokeWidth={1}
              initial={false}
              animate={{ y1: y(v), y2: y(v) }}
              transition={morph}
            />
            {!hidden && (
              <motion.text
                x={W - PAD.r + 8}
                fontSize={11}
                fill={MUTED}
                className="tabular-nums"
                initial={false}
                animate={{ attrY: y(v) + 3 }}
                transition={morph}
              >
                {axis.format(v)}
              </motion.text>
            )}
          </g>
        ))}

        {/* averages first, price on top */}
        <g clipPath={`url(#${uid}-reveal)`}>
          {[...AVERAGES].reverse().map((a) => (
            <motion.path
              key={a.key}
              fill="none"
              stroke={a.hue}
              strokeWidth={1.2}
              strokeDasharray={a.key === "slow" ? "4 3" : undefined}
              strokeLinejoin="round"
              style={{
                opacity: hot !== null && hot !== a.key ? 0.35 : 1,
                transition: fade,
              }}
              initial={false}
              animate={{ d: path(avg[a.key]) }}
              transition={morph}
            />
          ))}
          <motion.path
            fill="none"
            stroke="var(--foreground)"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ opacity: hot !== null ? 0.35 : 1, transition: fade }}
            initial={false}
            animate={{ d: path(price) }}
            transition={morph}
          />
        </g>

        {/* dates along the foot */}
        {foot.map((i, k) => (
          <text
            key={`${i}-${k}`}
            x={k === 0 ? 0 : k === FOOT - 1 ? W - PAD.r : x(i)}
            y={H - 5}
            textAnchor={k === 0 ? "start" : k === FOOT - 1 ? "end" : "middle"}
            fontSize={11}
            fill={MUTED}
          >
            {when(i)}
          </text>
        ))}

        {/* guide, one dot per line and the pointed close tagged on the axis (chart-overlay.tsx) */}
        {hover != null && (
          <g pointerEvents="none">
            <line
              x1={x(hover)}
              y1={8}
              x2={x(hover)}
              y2={H - PAD.b}
              stroke="var(--foreground)"
              strokeOpacity={0.16}
              strokeWidth={1}
            />
            {AVERAGES.map((a) => (
              <circle
                key={a.key}
                cx={x(hover)}
                cy={y(at(avg[a.key], hover))}
                r={2.2}
                fill={a.hue}
              />
            ))}
            <circle
              cx={x(hover)}
              cy={y(at(price, hover))}
              r={2.6}
              fill="var(--foreground)"
            />
            {!hidden && (
              <AxisTag x={W - PAD.r + 2} y={tagY} width={PAD.r - 4}>
                {fmt.format(at(price, hover))}
              </AxisTag>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}
