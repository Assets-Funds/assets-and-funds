import { X } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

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
      className={buttonVariants({ variant: "ghost", className: "gap-1.5" })}
    >
      <X className="size-4" aria-hidden />
      {children}
    </Link>
  );
}
