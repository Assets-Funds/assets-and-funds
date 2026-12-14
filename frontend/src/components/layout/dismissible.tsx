"use client";

import { X } from "lucide-react";
import { useState } from "react";

/**
 * Banner that its reader can close with an X.
 * shortcut: the choice lasts until the page is reloaded; persist it (cookie) if it becomes annoying.
 *
 * @param closeLabel - Accessible name of the close button.
 * @param children - Banner content.
 */
export function Dismissible({
  closeLabel,
  children,
}: {
  closeLabel: string;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div
      role="status"
      className="bg-warning-soft text-warning flex items-start gap-2 px-6 py-2 text-sm"
    >
      {children}
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-label={closeLabel}
        className="hover:bg-warning/15 -mr-2 ml-auto inline-flex size-6 shrink-0 items-center justify-center transition-colors duration-150 active:scale-90"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
