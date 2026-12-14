"use client";

import { Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Settings button with a dropdown panel for the display preferences (privacy mode, language,
 * theme). The options come in as children, so each keeps its own server action or client logic.
 * Closes with Escape and on outside click.
 *
 * @param labels - Accessible name of the button.
 * @param children - The option rows.
 */
export function SettingsMenu({
  label,
  children,
}: {
  label: string;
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
        aria-controls="settings-panel"
        aria-label={label}
        onClick={() => setOpen(!open)}
        className="group/settings transition-transform duration-150 active:scale-90 motion-reduce:transition-none"
      >
        <Settings
          aria-hidden
          className={`transition-transform duration-300 ease-out group-hover/settings:rotate-45 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
      </Button>
      {open && (
        <div
          aria-hidden
          className="fixed inset-0 z-10"
          onClick={() => setOpen(false)}
        />
      )}
      <div
        id="settings-panel"
        role="group"
        aria-label={label}
        className={`bg-background absolute top-full right-0 z-20 mt-2 flex w-72 max-w-[calc(100vw-2rem)] origin-top-right flex-col gap-1 border p-2 shadow-md transition-[opacity,transform,visibility] duration-150 ease-out motion-reduce:transition-none ${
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
