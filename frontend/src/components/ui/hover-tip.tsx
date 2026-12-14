/**
 * Wraps `children` with a tooltip that shows on hover and keyboard focus.
 *
 * With `delayed`, the wrapper is meant to hold readable content (a name, a cell): the tooltip
 * shows only after the pointer has rested on it for a second, it is not focusable, and screen
 * readers get the tip as extra text after the content instead of replacing it.
 *
 * @param tip - Tooltip text.
 * @param children - The element the tooltip belongs to.
 * @param className - Extra classes for the wrapper.
 * @param delayed - Show the tooltip after one second of hover instead of at once.
 */
export function HoverTip({
  tip,
  children,
  className = "",
  delayed = false,
}: {
  tip: string;
  children: React.ReactNode;
  className?: string;
  delayed?: boolean;
}): React.JSX.Element {
  const bubble =
    "bg-foreground text-background pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 px-2 py-1 text-xs font-normal whitespace-nowrap opacity-0 transition-opacity duration-150";
  if (delayed)
    return (
      <span className={`group/tip relative inline-flex ${className}`}>
        {children}
        <span
          aria-hidden
          className={`${bubble} group-hover/tip:opacity-100 group-hover/tip:delay-1000`}
        >
          {tip}
        </span>
        <span className="sr-only">{tip}</span>
      </span>
    );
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
        className={`${bubble} group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100`}
      >
        {tip}
      </span>
    </span>
  );
}
