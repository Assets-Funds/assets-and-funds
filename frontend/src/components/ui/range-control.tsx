/**
 * Row of toggle buttons that picks the period of a chart.
 *
 * @param label - Accessible name of the group.
 * @param ranges - Periods in display order.
 * @param names - Visible name of each period.
 * @param value - Selected period.
 * @param onChange - Called with the period the reader picks.
 */
export function RangeControl<R extends string>({
  label,
  ranges,
  names,
  value,
  onChange,
  className = "",
}: {
  label: string;
  ranges: readonly R[];
  names: Record<R, string>;
  value: R;
  onChange: (range: R) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex items-center gap-1 ${className}`}
    >
      {ranges.map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={r === value}
          onClick={() => {
            onChange(r);
          }}
          className="focus-ring text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground h-7 border-b-2 border-transparent px-2 text-xs transition-colors aria-pressed:font-medium"
        >
          {names[r]}
        </button>
      ))}
    </div>
  );
}
