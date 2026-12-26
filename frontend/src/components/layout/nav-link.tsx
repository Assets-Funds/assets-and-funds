"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { NavIcon } from "./nav-icon";

/** Sidebar item: the current one gets a 2 px mark and its own background. */
const ITEM =
  "hover:bg-muted aria-[current]:bg-sidebar-accent border-l-2 border-transparent text-sm no-underline focus-ring aria-[current]:border-primary aria-[current]:font-medium";

// Next moves between hashes with pushState, which fires no event: re-read after clicks too
function subscribeToHash(onChange: () => void): () => void {
  const later = () => void setTimeout(onChange);
  const events = ["hashchange", "popstate", "click"] as const;
  for (const e of events) window.addEventListener(e, later);
  return () => {
    for (const e of events) window.removeEventListener(e, later);
  };
}

/** Sidebar link to an in-page section, marked while its anchor is the current one. */
export function SectionLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const pathname = usePathname();
  const hash = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash,
    () => "",
  );
  return (
    <Link
      href={href}
      aria-current={`${pathname}${hash}` === href ? "location" : undefined}
      className={`${ITEM} text-muted-foreground hover:text-foreground py-1.5 pr-3 pl-11`}
    >
      {children}
    </Link>
  );
}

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
      className={`${ITEM} text-foreground flex items-center gap-3 px-3 py-2`}
    >
      <NavIcon href={href} />
      {children}
    </Link>
  );
}
