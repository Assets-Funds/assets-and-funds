import { formatPercent, type Locale } from "@/lib/format";

// Brand blue (--primary) and tints of it: the corporate palette, readable in light and dark.
/** Slice colours shared by the pie charts. */
export const COLORS = [
  "var(--primary)",
  "color-mix(in oklab, var(--primary) 62%, white)",
  "color-mix(in oklab, var(--primary) 38%, white)",
  "color-mix(in oklab, var(--primary) 78%, black)",
  "color-mix(in oklab, var(--primary) 22%, white)",
] as const;

/** One slice: `weight` is a decimal fraction from the backend, used only for geometry. */
export type PieSlice = {
  key: string;
  label: string;
  weight: string;
  value: React.ReactNode;
};

type Band = { inner: number; outer: number };

const CIRCUMFERENCE = (r: number): number => 2 * Math.PI * r;

/** Arcs of one band: a circle of radius mid-band whose stroke is as thick as the band. */
function Arcs({
  slices,
  colors,
  band,
}: {
  slices: readonly PieSlice[];
  colors: readonly string[];
  band: Band;
}): React.JSX.Element {
  const r = (band.inner + band.outer) / 2;
  const c = CIRCUMFERENCE(r);
  const lengths = slices.map(
    (s) => Math.max(0, Math.min(1, Number(s.weight))) * c,
  );
  return (
    <>
      {slices.map((s, i) => (
        <circle
          key={s.key}
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={colors[i] ?? COLORS[0]}
          strokeWidth={band.outer - band.inner}
          // a thin background-coloured gap separates neighbours
          strokeDasharray={`${Math.max(0, (lengths[i] ?? 0) - 0.6)} ${c}`}
          strokeDashoffset={-lengths.slice(0, i).reduce((a, n) => a + n, 0)}
        />
      ))}
    </>
  );
}

function Legend({
  slices,
  colors,
  locale,
}: {
  slices: readonly PieSlice[];
  colors: readonly string[];
  locale: Locale;
}): React.JSX.Element {
  return (
    <ul className="flex w-full flex-col gap-2 text-sm">
      {slices.map((s, i) => (
        <li key={s.key} className="flex items-center gap-2">
          <span
            className="size-3 shrink-0"
            style={{ background: colors[i] }}
            aria-hidden
          />
          <span className="grow">{s.label}</span>
          <span className="tabular-nums">
            {s.value} · {formatPercent(s.weight, locale)}
          </span>
        </li>
      ))}
    </ul>
  );
}

const Svg = ({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element => (
  <svg
    viewBox="0 0 100 100"
    className="size-56 shrink-0 -rotate-90"
    role="img"
    aria-label={label}
  >
    <circle cx="50" cy="50" r="50" fill="var(--muted)" />
    {children}
  </svg>
);

/**
 * Pie chart with a legend. The legend writes label, value and percentage for every slice, so the
 * pie is a glanceable summary and colour is never the only cue.
 *
 * @param slices - Slices in display order (biggest first).
 * @param label - Accessible name of the chart.
 * @param horizontal - Put the legend beside the chart on wide screens.
 */
export function PieChart({
  slices,
  locale,
  label,
  horizontal = false,
}: {
  slices: readonly PieSlice[];
  locale: Locale;
  label: string;
  /** Chart beside its legend from `md` up, to use wide cards. */
  horizontal?: boolean;
}): React.JSX.Element {
  const colors = slices.map((_, i) => COLORS[i % COLORS.length] ?? COLORS[0]);
  return (
    <div
      className={`flex flex-col items-center gap-6 ${horizontal ? "md:flex-row md:justify-center md:gap-12" : ""}`}
    >
      <Svg label={label}>
        <Arcs slices={slices} colors={colors} band={{ inner: 0, outer: 50 }} />
      </Svg>
      <div className={horizontal ? "w-full md:max-w-sm" : "w-full"}>
        <Legend slices={slices} colors={colors} locale={locale} />
      </div>
    </div>
  );
}

/** A group (inner pie) with its children (outer ring). */
export type PieGroup = PieSlice & { children: readonly PieSlice[] };

/**
 * Two-level pie: the inner pie shows the groups (for example renta variable / renta fija) and the
 * outer ring splits each group into its parts (acciones, ETFs…) in a lighter shade of the
 * group's colour. Child weights are fractions of the whole, so they line up with their group.
 *
 * @param groups - Groups in display order, each with its children.
 * @param label - Accessible name of the chart.
 */
export function NestedPieChart({
  groups,
  locale,
  label,
}: {
  groups: readonly PieGroup[];
  locale: Locale;
  label: string;
}): React.JSX.Element {
  const groupColors = groups.map(
    (_, i) => COLORS[i % COLORS.length] ?? COLORS[0],
  );
  const children = groups.flatMap((g) => g.children);
  const childColors = groups.flatMap((g, gi) =>
    g.children.map(
      (_, ci) =>
        `color-mix(in oklab, ${groupColors[gi]} ${Math.max(35, 85 - ci * 22)}%, white)`,
    ),
  );
  return (
    <div className="flex flex-col items-center gap-6">
      <Svg label={label}>
        <Arcs
          slices={groups}
          colors={groupColors}
          band={{ inner: 0, outer: 30 }}
        />
        <Arcs
          slices={children}
          colors={childColors}
          band={{ inner: 31, outer: 50 }}
        />
      </Svg>
      <div className="flex w-full flex-col gap-4">
        {groups.map((g, gi) => {
          const start = groups
            .slice(0, gi)
            .reduce((n, x) => n + x.children.length, 0);
          return (
            <div key={g.key} className="flex flex-col gap-2">
              <Legend
                slices={[g]}
                colors={[groupColors[gi] ?? COLORS[0]]}
                locale={locale}
              />
              <div className="border-border ml-5 border-l pl-3">
                <Legend
                  slices={g.children}
                  colors={childColors.slice(start, start + g.children.length)}
                  locale={locale}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
