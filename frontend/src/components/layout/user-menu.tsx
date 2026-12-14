"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Account button (the user's picture) with a dropdown panel: who is signed in, the profile
 * link and sign out. The rows come in as children so sign out keeps its server action.
 * Closes with Escape, on outside click and when a row is used.
 *
 * @param label - Accessible name of the button.
 * @param avatar - What the button shows.
 * @param children - The panel content.
 */
export function UserMenu({
  label,
  avatar,
  children,
}: {
  label: string;
  avatar: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-expanded={open}
        aria-controls="user-panel"
        aria-label={label}
        onClick={() => setOpen(!open)}
        className="transition-transform duration-150 active:scale-90 motion-reduce:transition-none"
      >
        {avatar}
      </Button>
      {open && (
        <div
          aria-hidden
          className="fixed inset-0 z-10"
          onClick={() => setOpen(false)}
        />
      )}
      <div
        id="user-panel"
        role="group"
        aria-label={label}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a, button")) setOpen(false);
        }}
        className={`bg-background absolute top-full right-0 z-20 mt-2 flex w-60 max-w-[calc(100vw-2rem)] origin-top-right flex-col gap-1 border p-2 shadow-md transition-[opacity,transform,visibility] duration-150 ease-out motion-reduce:transition-none ${
          open
            ? "visible scale-100 opacity-100"
            : "invisible scale-95 opacity-0"
        }`}
      >
        {children}
      </div>
    </div>
  );
}
