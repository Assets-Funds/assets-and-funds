/**
 * Pulsing block that stands in for content still loading. Decorative: pair it with a status
 * text for screen readers.
 *
 * @param className - Size and layout classes.
 */
export function Skeleton({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <div
      aria-hidden
      className={`bg-muted animate-pulse motion-reduce:animate-none ${className ?? ""}`}
    />
  );
}
