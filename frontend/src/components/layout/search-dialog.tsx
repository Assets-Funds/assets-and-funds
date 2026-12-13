"use client";

import { Search } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Header search: a link to `/buscar` that, with JavaScript, opens a native modal dialog
 * (focus trap and Escape for free) and answers `⌘K` / `Ctrl+K`. The form is a plain GET.
 *
 * @param labels - Translated texts: button, field, submit and close.
 */
export function SearchDialog({
  labels,
}: {
  labels: { open: string; field: string; submit: string; close: string };
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        dialog.current?.showModal();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        nativeButton={false}
        render={<a href="/buscar" />}
        aria-label={labels.open}
        aria-keyshortcuts="Control+K Meta+K"
        title={`${labels.open} (⌘K / Ctrl+K)`}
        onClick={(e) => {
          e.preventDefault();
          dialog.current?.showModal();
        }}
      >
        <Search aria-hidden />
      </Button>
      <dialog
        ref={dialog}
        aria-label={labels.open}
        className="bg-background text-foreground m-auto w-full max-w-md border p-4 backdrop:bg-black/50"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close(); // click on the backdrop
        }}
      >
        <form method="get" action="/buscar" className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            {labels.field}
            <Input
              ref={input}
              type="search"
              name="q"
              required
              maxLength={100}
              autoFocus
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => dialog.current?.close()}
            >
              {labels.close}
            </Button>
            <Button type="submit">{labels.submit}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
