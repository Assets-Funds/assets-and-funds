"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavIcon } from "./nav-icon";

/** Sidebar link that marks the current section with `aria-current`. */
export function NavLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const pathname = usePathname();
  const current = href === "/" ? pathname === "/" : pathname.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className="text-foreground hover:bg-muted aria-[current=page]:bg-muted flex items-center gap-3 px-3 py-2 text-sm no-underline aria-[current=page]:font-medium"
    >
      <NavIcon href={href} />
      {children}
    </Link>
  );
}
