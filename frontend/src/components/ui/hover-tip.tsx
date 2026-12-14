/**
 * Wraps `children` with a tooltip that shows on hover and keyboard focus.
 *
 * @param tip - Tooltip text.
 * @param children - The element the tooltip belongs to.
 * @param className - Extra classes for the wrapper.
 */
export function HoverTip({
  tip,
  children,
  className = "",
}: {
  tip: string;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      tabIndex={0}
      role="note"
      aria-label={tip}
      className={`group/tip relative inline-flex outline-none ${className}`}
    >
      {children}
      <span
        aria-hidden
        className="bg-foreground text-background pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 px-2 py-1 text-xs font-normal whitespace-nowrap opacity-0 transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100"
      >
        {tip}
      </span>
    </span>
  );
}
