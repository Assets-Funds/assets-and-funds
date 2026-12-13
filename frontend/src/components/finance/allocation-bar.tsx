import { formatPercent, type Locale } from "@/lib/format";

/**
 * Horizontal bars of one colour sorted by weight, each with its label and value written out
 * (colour is never the only cue). Weights come from the backend as decimal fractions.
 */
export function AllocationBar({
  rows,
  locale,
}: {
  rows: readonly {
    key: string;
    label: string;
    weight: string;
    value: React.ReactNode;
  }[];
  locale: Locale;
}): React.JSX.Element {
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.key} className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between gap-2">
            <span>{r.label}</span>
            <span className="tabular-nums">
              {r.value} · {formatPercent(r.weight, locale)}
            </span>
          </div>
          <div className="bg-muted h-2" aria-hidden>
            <div
              className="bg-primary h-full"
              style={{
                width: `${Math.min(100, Math.max(0, Number(r.weight) * 100))}%`,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
