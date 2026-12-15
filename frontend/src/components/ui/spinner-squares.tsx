const DELAYS_S = [0, 0.2, 0.4] as const;

/**
 * Three squares that grow and light up in turn, for work whose end is unknown (a page loading).
 *
 * @param label - Text read by screen readers while it shows.
 * @param className - Extra classes; the squares take the text colour.
 */
export function SpinnerSquares({
  label,
  className,
}: {
  label: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div role="status" className={`flex items-center gap-1 ${className ?? ""}`}>
      {DELAYS_S.map((delay) => (
        <span
          key={delay}
          aria-hidden
          className="spinner-square size-1.5 bg-current"
          style={{ animationDelay: `${delay}s` }}
        />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
