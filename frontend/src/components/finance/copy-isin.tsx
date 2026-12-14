"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/**
 * ISIN (or any identifier) followed by a button that copies it to the clipboard. The button
 * shows a check for two seconds and announces the copy to screen readers.
 *
 * @param value - Text to show.
 * @param text - Text to copy when it differs from `value`.
 * @param labels - Accessible name of the button (`copy`) and the confirmation (`copied`).
 */
export function CopyIsin({
  value,
  text = value,
  labels,
}: {
  value: string;
  text?: string;
  labels: { copy: string; copied: string };
}): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <span className="inline-flex items-center gap-1">
      {value}
      <button
        type="button"
        aria-label={`${labels.copy} ${value}`}
        title={done ? labels.copied : labels.copy}
        onClick={() => {
          // shortcut: no fallback for browsers without the async clipboard API (needs https or localhost)
          void navigator.clipboard.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          });
        }}
        className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring inline-flex size-6 shrink-0 items-center justify-center outline-none focus-visible:ring-2"
      >
        {done ? (
          <Check aria-hidden className="size-3.5" />
        ) : (
          <Copy aria-hidden className="size-3.5" />
        )}
      </button>
      <span role="status" className="sr-only">
        {done ? labels.copied : ""}
      </span>
    </span>
  );
}
