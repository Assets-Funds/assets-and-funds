import { formatPercent, type Locale } from "@/lib/format";

const COLORS = [
  "var(--chart-5)",
  "var(--chart-2)",
  "var(--chart-1)",
  "var(--chart-4)",
  "var(--chart-3)",
  "var(--primary-deep)",
  "var(--muted-foreground)",
] as const;

const RADIUS = 40;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 1.2; // visible separation between slices, in circumference units

/**
 * Donut plot with a legend. The legend writes label, value and percentage for every slice, so
 * the ring is a glanceable summary and colour is never the only cue. Weights are decimal
 * fractions from the backend; they only drive geometry here, never money maths.
 */
export function AllocationDonut({
  rows,
  locale,
  label,
  center,
}: {
  rows: readonly {
    key: string;
    label: string;
    weight: string;
    value: React.ReactNode;
  }[];
  locale: Locale;
  /** Accessible name of the plot. */
  label: string;
  /** Optional content in the hole (for example the total). */
  center?: React.ReactNode;
}): React.JSX.Element {
  const lengths = rows.map(
    (r) => Math.max(0, Math.min(1, Number(r.weight))) * CIRCUMFERENCE,
  );
  const slices = rows.map((r, i) => ({
    ...r,
    length: lengths[i] ?? 0,
    offset: lengths.slice(0, i).reduce((sum, n) => sum + n, 0),
    color: COLORS[i % COLORS.length],
  }));

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row">
      <div className="relative size-44 shrink-0">
        <svg
          viewBox="0 0 100 100"
          className="size-full -rotate-90"
          role="img"
          aria-label={label}
        >
          <circle
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="14"
          />
          {slices.map((s) => (
            <circle
              key={s.key}
              cx="50"
              cy="50"
              r={RADIUS}
              fill="none"
              stroke={s.color}
              strokeWidth="14"
              strokeDasharray={`${Math.max(0, s.length - GAP)} ${CIRCUMFERENCE}`}
              strokeDashoffset={-s.offset}
            />
          ))}
        </svg>
        {center ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-sm">
            {center}
          </div>
        ) : null}
      </div>
      <ul className="flex w-full flex-col gap-2 text-sm">
        {slices.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span
              className="size-3 shrink-0 rounded-full"
              style={{ background: s.color }}
              aria-hidden
            />
            <span className="grow">{s.label}</span>
            <span className="tabular-nums">
              {s.value} · {formatPercent(s.weight, locale)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
