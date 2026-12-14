"use client";

import { X } from "lucide-react";
import { useState } from "react";

/**
 * Banner that its reader can close with an X. The choice is kept in a cookie for a year, so the
 * server can leave the banner out on later visits.
 *
 * @param closeLabel - Accessible name of the close button.
 * @param cookie - Name and value stored when it is closed (`[a-z0-9=-]` only, no encoding is done).
 * @param children - Banner content.
 */
export function Dismissible({
  closeLabel,
  cookie,
  children,
}: {
  closeLabel: string;
  cookie: { name: string; value: string };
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
        onClick={() => {
          document.cookie = `${cookie.name}=${cookie.value}; max-age=31536000; path=/; samesite=lax`;
          setOpen(false);
        }}
        aria-label={closeLabel}
        className="hover:bg-warning/15 -mr-2 ml-auto inline-flex size-6 shrink-0 items-center justify-center transition-colors duration-150 active:scale-90"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
