"use client";

import { SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Folds a filter form behind a button below `sm`; from `sm` up the form is always shown.
 *
 * @param label - Button text.
 * @param active - Text with the number of filters in use; omitted when there are none.
 */
export function FiltersToggle({
  label,
  active,
  children,
}: {
  label: string;
  active?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <Button
        type="button"
        variant="outline"
        className="self-start sm:hidden"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden />
        {label}
        {active !== undefined && (
          <span className="text-muted-foreground">· {active}</span>
        )}
      </Button>
      <div id={id} className={open ? undefined : "max-sm:hidden"}>
        {children}
      </div>
    </div>
  );
}
