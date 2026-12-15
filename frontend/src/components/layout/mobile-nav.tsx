"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { BrandLink } from "./logo";
import { NavIcon } from "./nav-icon";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Navigation for screens narrower than `lg`: a button that opens a dropdown panel under the header
 * (the sidebar is hidden there). It closes with Escape, on outside click and after navigating.
 *
 * @param items - Links with their translated label, and optional in-page links under them.
 * @param labels - Accessible names of the button, per state, and of the navigation.
 */
export function MobileNav({
  items,
  labels,
}: {
  items: readonly {
    href: string;
    label: string;
    /** In-page links shown under the item. */
    sub?: readonly { href: string; label: string }[];
  }[];
  labels: { open: string; close: string; navigation: string };
}): React.JSX.Element {
  const pathname = usePathname();
  // remember the page it was opened on: navigating elsewhere closes it without an effect
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpenedOn(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="lg:hidden">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={open ? labels.close : labels.open}
        onClick={() => setOpenedOn(open ? null : pathname)}
        className="active:scale-90"
      >
        <Menu
          aria-hidden
          className={`transition-all duration-200 motion-reduce:transition-none ${open ? "absolute scale-50 rotate-90 opacity-0" : ""}`}
        />
        <X
          aria-hidden
          className={`transition-all duration-200 motion-reduce:transition-none ${open ? "" : "absolute scale-50 -rotate-90 opacity-0"}`}
        />
      </Button>
      {/* click-away layer under the panel */}
      {open && (
        <div
          aria-hidden
          className="fixed inset-0 z-10"
          onClick={() => setOpenedOn(null)}
        />
      )}
      <nav
        id="mobile-nav"
        aria-label={labels.navigation}
        className={`bg-background absolute inset-x-0 top-full z-20 flex flex-col border-b p-2 shadow-md transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none ${
          open
            ? "visible translate-y-0 opacity-100"
            : "invisible -translate-y-2 opacity-0"
        }`}
      >
        <BrandLink
          className="mb-2 px-3 pt-1 pb-3"
          onClick={() => setOpenedOn(null)}
        />
        {items.map((item) => {
          const current =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);
          return (
            <Fragment key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className="text-foreground hover:bg-muted aria-[current=page]:bg-muted flex items-center gap-3 px-3 py-3 text-base no-underline aria-[current=page]:font-medium"
              >
                <NavIcon href={item.href} />
                {item.label}
              </Link>
              {item.sub?.map((sub) => (
                // same page: the pathname does not change, so close the panel by hand
                <Link
                  key={sub.href}
                  href={sub.href}
                  onClick={() => setOpenedOn(null)}
                  className="text-muted-foreground hover:bg-muted hover:text-foreground py-2 pr-3 pl-11 text-base no-underline"
                >
                  {sub.label}
                </Link>
              ))}
            </Fragment>
          );
        })}
      </nav>
    </div>
  );
}
