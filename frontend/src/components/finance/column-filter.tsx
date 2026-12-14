"use client";

import { Check, Landmark, ListFilter } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** One choice of a column filter; `href` is the page with that choice applied. */
export type FilterOption = { key: string; label: string; href: string };

/**
 * Filter button for a table header. It opens a list of links, one per choice, with the current
 * one ticked; picking a choice navigates, so the filter lives in the URL. The list is placed
 * `fixed` under the button because the table sits in a scrolling box that would clip it.
 * Closes with Escape, on outside click, on scroll and on resize.
 *
 * @param label - Accessible name of the button (for example "Filter by provider").
 * @param options - Choices; the first is usually "all".
 * @param selected - Key of the current choice.
 * @param active - Whether a filter is applied, so the button can say so.
 * @param icon - Icon of the button; give each filter of one header its own so they can be told apart.
 */
export function ColumnFilter({
  label,
  options,
  selected,
  active,
  icon = "filter",
}: {
  label: string;
  options: readonly FilterOption[];
  selected: string;
  active: boolean;
  icon?: "filter" | "provider";
}): React.JSX.Element {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = pos !== null;
  const Icon = icon === "provider" ? Landmark : ListFilter;

  useEffect(() => {
    if (!open) return;
    const close = (): void => setPos(null);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => {
          const r = button.current?.getBoundingClientRect();
          setPos(open || !r ? null : { left: r.left, top: r.bottom + 4 });
        }}
        className={`hover:bg-muted focus-visible:ring-ring ml-1 inline-flex size-7 items-center justify-center align-middle transition-colors duration-150 outline-none focus-visible:ring-2 ${active ? "text-primary" : "text-muted-foreground"}`}
      >
        <Icon aria-hidden className="size-4" />
      </button>
      {open && (
        <>
          <div
            aria-hidden
            className="fixed inset-0 z-40"
            onClick={() => setPos(null)}
          />
          <ul
            role="menu"
            aria-label={label}
            style={{ left: pos.left, top: pos.top }}
            className="bg-background fixed z-50 flex max-h-72 w-60 max-w-[calc(100vw-2rem)] flex-col overflow-y-auto p-1 text-sm font-normal shadow-md"
          >
            {options.map((o) => (
              <li key={o.key} role="none">
                <Link
                  role="menuitemradio"
                  aria-checked={o.key === selected}
                  href={o.href}
                  scroll={false}
                  onClick={() => setPos(null)}
                  className="text-foreground hover:bg-muted flex items-center gap-2 px-3 py-2 no-underline"
                >
                  <Check
                    aria-hidden
                    className={`size-4 shrink-0 ${o.key === selected ? "" : "invisible"}`}
                  />
                  <span className="truncate">{o.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
