import Link from "next/link";

/**
 * Previous / next links with a status line. Renders nothing for a single page.
 *
 * @param label - Accessible name of the navigation.
 * @param status - Text between the links (e.g. "Page 2 of 3").
 * @param previous - Link to the previous page, `undefined` on the first.
 * @param next - Link to the next page, `undefined` on the last.
 */
export function Pagination({
  label,
  status,
  previous,
  next,
  texts,
  pages,
}: {
  label: string;
  status: string;
  previous?: string;
  next?: string;
  texts: { previous: string; next: string };
  pages: number;
}): React.JSX.Element | null {
  if (pages <= 1) return null;
  const link = (href: string | undefined, text: string): React.JSX.Element =>
    href ? (
      <Link
        href={href}
        rel="nofollow"
        scroll={false}
        className="hover:bg-muted inline-flex h-8 items-center px-3 no-underline transition-colors duration-150"
      >
        {text}
      </Link>
    ) : (
      <span
        aria-disabled="true"
        className="text-muted-foreground inline-flex h-8 items-center px-3"
      >
        {text}
      </span>
    );
  return (
    <nav
      aria-label={label}
      className="flex items-center justify-between gap-4 pt-4 text-sm"
    >
      {link(previous, texts.previous)}
      <span className="text-muted-foreground">{status}</span>
      {link(next, texts.next)}
    </nav>
  );
}
