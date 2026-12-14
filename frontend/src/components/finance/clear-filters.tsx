import { X } from "lucide-react";
import Link from "next/link";

/**
 * "Clear filters" link: same 32 px height as the form controls (so it lines up with them) and an
 * X icon so it reads as an action.
 *
 * @param href - Same screen without the filters.
 */
export function ClearFilters({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Link
      href={href}
      className="text-foreground hover:bg-muted inline-flex h-8 items-center gap-1.5 px-2 text-sm no-underline transition-colors duration-150"
    >
      <X className="size-4" aria-hidden />
      {children}
    </Link>
  );
}
