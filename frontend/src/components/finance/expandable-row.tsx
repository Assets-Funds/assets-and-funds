"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { TableCell, TableRow } from "@/components/ui/table";

/**
 * Table row with a toggle that reveals a second row of details under it.
 *
 * @param cells - The row's own cells, without the toggle cell.
 * @param detail - Content of the revealed row.
 * @param columns - Number of columns of the table, so the detail spans all of them.
 * @param className - Extra classes for the main row.
 * @param labels - Accessible names of the toggle when closed (`show`) and open (`hide`).
 */
export function ExpandableRow({
  cells,
  detail,
  columns,
  className,
  labels,
}: {
  cells: React.ReactNode;
  detail: React.ReactNode;
  columns: number;
  className?: string;
  labels: { show: string; hide: string };
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TableRow className={cn(open && "border-b-0", className)}>
        {cells}
        <TableCell className="px-0 text-right sm:px-3">
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? labels.hide : labels.show}
            onClick={() => setOpen(!open)}
            className="hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-6 items-center justify-center transition-colors duration-150 outline-none focus-visible:ring-2 sm:size-8"
          >
            <ChevronDown
              aria-hidden
              className={`size-4 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
            />
          </button>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow className="bg-muted/30 hover:bg-muted/30">
          <TableCell colSpan={columns} className="px-1.5 py-2 sm:px-3">
            {detail}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
