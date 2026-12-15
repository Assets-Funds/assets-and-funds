"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavIcon } from "./nav-icon";

/**
 * Navigation for screens narrower than `lg` (the sidebar is hidden there): a bar fixed to the
 * bottom of the screen, within reach of the thumb, with one tab per main page.
 *
 * @param items - Links with their translated label.
 * @param label - Accessible name of the navigation.
 */
export function MobileNav({
  items,
  label,
}: {
  items: readonly { href: string; label: string }[];
  label: string;
}): React.JSX.Element {
  const pathname = usePathname();
  return (
    <nav
      aria-label={label}
      className="bg-background fixed inset-x-0 bottom-0 z-30 grid h-[calc(4rem+env(safe-area-inset-bottom))] border-t pb-[env(safe-area-inset-bottom)] lg:hidden"
      style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}
    >
      {items.map((item) => {
        const current =
          item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? "page" : undefined}
            className="text-muted-foreground aria-[current=page]:text-foreground flex flex-col items-center justify-center gap-1 text-xs no-underline aria-[current=page]:font-medium"
          >
            <NavIcon href={item.href} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
