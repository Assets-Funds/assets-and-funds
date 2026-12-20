"use client";

import { MousePointerClick } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { formatPercent, type Locale } from "@/lib/format";

/** Chart colours `--chart-1…5` in slice order; `--chart-6` is kept for the "other" slice. */
const COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

const colorOf = (key: string, i: number): string =>
  key === "other" ? "var(--chart-6)" : (COLORS[i % COLORS.length] as string); // the modulo keeps the index in range

/** One asset inside a slice. `weight` is its share of the whole pie (decimal fraction). */
export type PieItem = {
  key: string;
  label: string;
  weight: string;
  value: React.ReactNode;
};

/** A slice with the detail shown when it is selected. */
export type InteractiveSlice = {
  key: string;
  label: string;
  /** Share of the whole pie, a decimal fraction used only for geometry and display. */
  weight: string;
  value: React.ReactNode;
  /** Short line under the name, for example "3 positions". */
  meta: string;
  /** Largest assets of the slice, already limited by the caller. */
  items: readonly PieItem[];
  /** Text of the "and N more" line, when the caller left some assets out. */
  more?: string;
  /** Link that filters the page to this slice. */
  href?: string;
};

type Labels = {
  /** Hint shown while nothing is selected. */
  hint: string;
  /** Heading of the asset list. */
  items: string;
  /** Column titles: amount in EUR, share of the whole portfolio. */
  amount: string;
  share: string;
  /** Text of the filter link. */
  filter: string;
  /** Text of the button that clears the selection. */
  clear: string;
};

const R = 44;

// rounded: Math.sin/cos can differ in the last digits between the server and the browser, which
// React reports as a hydration mismatch in the path data
const round = (n: number): number => Math.round(n * 1000) / 1000;

function point(angle: number, r: number): [number, number] {
  return [round(50 + r * Math.cos(angle)), round(50 + r * Math.sin(angle))];
}

function wedge(a0: number, a1: number): string {
  const [x0, y0] = point(a0, R);
  const [x1, y1] = point(a1, R);
  return `M50 50 L${x0} ${y0} A${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1} Z`;
}

/**
 * Pie chart that answers back: nothing is highlighted until a legend row is hovered, focused or
 * clicked (click or Enter pins it); then its slice pops out, the rest dim, and a detail panel lists the assets behind it. The legend is made of
 * the same controls, large enough to read and to hit, with a bar that shows the share at a
 * glance. Colour is never the only cue: every slice and row carries its name and percentage.
 *
 * @param slices - Slices in display order (biggest first).
 * @param locale - Active locale, for percentages.
 * @param label - Accessible name of the chart.
 * @param labels - Translated texts of the controls.
 */
export function InteractivePie({
  slices,
  locale,
  label,
  labels,
}: {
  slices: readonly InteractiveSlice[];
  locale: Locale;
  label: string;
  labels: Labels;
}): React.JSX.Element {
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const activeKey = hovered ?? pinned;
  const active = slices.find((s) => s.key === activeKey);
  const toggle = (key: string): void =>
    setPinned((cur) => (cur === key ? null : key));

  const wedges = slices.map((s, i) => {
    const before = slices
      .slice(0, i)
      .reduce((n, x) => n + Math.min(1, Math.max(0, Number(x.weight))), 0);
    const share = Math.min(1, Math.max(0, Number(s.weight)));
    const a0 = -Math.PI / 2 + before * 2 * Math.PI;
    const a1 = a0 + share * 2 * Math.PI;
    return { s, i, a0, a1, mid: (a0 + a1) / 2, full: share > 0.9999 };
  });

  const control = (s: InteractiveSlice): React.HTMLAttributes<Element> => ({
    onMouseEnter: () => setHovered(s.key),
    onMouseLeave: () => setHovered(null),
    onFocus: () => setHovered(s.key),
    onBlur: () => setHovered(null),
    onClick: () => toggle(s.key),
  });

  return (
    // container queries: the pie sits beside its legend only when its own box is wide enough,
    // whatever the screen is (two pies share the row on the overview)
    <div className="@container">
      <div
        className="grid items-center gap-8 @2xl:grid-cols-[auto_1fr]"
        onKeyDown={(e) => {
          if (e.key === "Escape") setPinned(null);
        }}
      >
        <svg
          viewBox="-4 -4 108 108"
          role="img"
          aria-label={label}
          className="mx-auto size-56 shrink-0 @2xl:size-72"
        >
          {wedges.map(({ s, i, a0, a1, mid, full }) => {
            const on = s.key === activeKey;
            const [dx, dy] = point(mid, on ? 3.5 : 0).map((n) => n - 50) as [
              number,
              number,
            ]; // pop out along the bisector
            const common = {
              fill: colorOf(s.key, i),
              stroke: "var(--card)",
              strokeWidth: 1,
              vectorEffect: "non-scaling-stroke",
              className:
                "transition-[transform,opacity] duration-200 motion-reduce:transition-none",
              style: {
                transform: `translate(${dx}px, ${dy}px)`,
                opacity: activeKey && !on ? 0.4 : 1,
              },
            };
            return full ? (
              <circle key={s.key} cx="50" cy="50" r={R} {...common} />
            ) : (
              <path key={s.key} d={wedge(a0, a1)} {...common} />
            );
          })}
        </svg>

        <div className="flex min-w-0 flex-col gap-6">
          <ul className="flex flex-col gap-1">
            {slices.map((s, i) => {
              const on = s.key === activeKey;
              return (
                <li key={s.key}>
                  <button
                    type="button"
                    aria-pressed={pinned === s.key}
                    {...control(s)}
                    className={`hover:bg-muted focus-ring flex w-full flex-col gap-1.5 p-3 text-left transition-colors duration-150 outline-none ${on ? "bg-muted" : ""}`}
                  >
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden
                        className="size-4 shrink-0"
                        style={{ background: colorOf(s.key, i) }}
                      />
                      <span className="min-w-0 grow text-base font-medium">
                        {s.label}
                      </span>
                      <span className="text-muted-foreground whitespace-nowrap tabular-nums">
                        {s.value}
                      </span>
                      <span className="w-16 text-right text-base font-semibold tabular-nums">
                        {formatPercent(s.weight, locale)}
                      </span>
                    </span>
                    <span aria-hidden className="bg-muted block h-1.5">
                      <span
                        className="block h-full transition-[width] duration-300 motion-reduce:transition-none"
                        style={{
                          width: `${Math.round(Number(s.weight) * 100)}%`,
                          background: colorOf(s.key, i),
                        }}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div
            aria-live="polite"
            className="bg-muted/40 flex flex-col gap-3 px-4 py-3"
          >
            {active ? (
              <>
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <p className="font-serif text-xl">{active.label}</p>
                    <p className="text-muted-foreground text-sm">
                      {active.meta}
                    </p>
                  </div>
                  <p className="flex flex-col items-end gap-1 tabular-nums">
                    <span className="text-lg font-semibold">
                      {active.value}
                    </span>
                    <span className="bg-primary/15 text-link px-2 py-0.5 text-sm font-medium">
                      {formatPercent(active.weight, locale)} {labels.share}
                    </span>
                  </p>
                </div>
                <ul className="flex flex-col gap-1.5 text-sm">
                  <li className="text-muted-foreground flex items-baseline gap-3 text-xs font-medium tracking-wider uppercase">
                    <span className="grow">{labels.items}</span>
                    <span>{labels.amount}</span>
                    <span className="w-16 text-right">{labels.share}</span>
                  </li>
                  {active.items.map((it) => (
                    <li key={it.key} className="flex items-baseline gap-3">
                      <span className="grow truncate">{it.label}</span>
                      <span className="font-medium tabular-nums">
                        {it.value}
                      </span>
                      <span className="text-link w-16 text-right tabular-nums">
                        {formatPercent(it.weight, locale)}
                      </span>
                    </li>
                  ))}
                  {active.more && (
                    <li className="text-muted-foreground">{active.more}</li>
                  )}
                </ul>
                <div className="flex gap-4 text-sm">
                  {active.href && (
                    <Link href={active.href} className="font-medium underline">
                      {active.href && labels.filter}
                    </Link>
                  )}
                  {pinned && (
                    <button
                      type="button"
                      onClick={() => setPinned(null)}
                      className="text-muted-foreground hover:text-foreground underline"
                    >
                      {labels.clear}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-muted-foreground flex items-center gap-2 text-sm">
                <MousePointerClick aria-hidden className="size-4 shrink-0" />
                {labels.hint}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
