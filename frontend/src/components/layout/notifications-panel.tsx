"use client";

import { Bell, Check, Copy } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/** One alert, already translated on the server. */
export type NotificationView = {
  id: string;
  severity: "info" | "warning" | "critical";
  severityLabel: string;
  title: string;
  detail: string;
  command: string | null;
  /** Card of the affected provider. */
  href: string | null;
  createdAt: string;
  when: string;
};

const KEY = "aaf:notifications-seen";
const SERVER = "server"; // no dot in the server render: "read" lives only in the browser
const listeners = new Set<() => void>();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const read = (): string => localStorage.getItem(KEY) ?? "";

const TONE = {
  info: "bg-primary-soft text-foreground",
  warning: "bg-warning-soft text-warning",
  critical: "bg-negative-soft text-negative",
} as const;

/**
 * Bell with the alert list. "Read" is the time of the last visit, kept in `localStorage`
 * because the API has no write for it.
 */
export function NotificationsPanel({
  items,
  labels,
}: {
  items: readonly NotificationView[];
  labels: {
    button: string;
    title: string;
    empty: string;
    copy: string;
    copied: string;
    unread: string;
    command: string;
    view: string;
  };
}): React.JSX.Element {
  const seen = useSyncExternalStore(subscribe, read, () => SERVER);
  const [copied, setCopied] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const unread =
    seen === SERVER ? 0 : items.filter((n) => n.createdAt > seen).length;

  function onOpenChange(next: boolean): void {
    setOpen(next);
    if (next) return;
    localStorage.setItem(KEY, new Date().toISOString()); // mark as read on close, so the dots stay while reading
    listeners.forEach((l) => l());
  }

  async function copy(id: string, command: string): Promise<void> {
    await navigator.clipboard.writeText(command);
    setCopied(id);
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="group/bell"
            aria-label={
              unread
                ? `${labels.button} (${labels.unread}: ${unread})`
                : labels.button
            }
          />
        }
      >
        <span className="relative">
          <Bell
            aria-hidden
            className={`origin-top group-hover/bell:animate-[bell-ring_700ms_ease-in-out] ${unread > 0 ? "animate-[bell-ring_700ms_ease-in-out_2]" : ""}`}
          />
          {unread > 0 && (
            <span
              className="bg-negative absolute -top-1 -right-1 size-2 rounded-full"
              aria-hidden
            />
          )}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-96 max-w-[calc(100vw-2rem)] gap-3"
      >
        <h2 className="font-serif text-lg">{labels.title}</h2>
        {items.length === 0 && <p className="text-sm">{labels.empty}</p>}
        <ul className="flex max-h-96 flex-col gap-3 overflow-y-auto">
          {items.map((n) => (
            <li
              key={n.id}
              className="flex flex-col gap-1 border-b pb-3 text-sm last:border-b-0"
            >
              <span
                className={`w-fit px-1.5 py-0.5 text-xs ${TONE[n.severity]}`}
              >
                {n.severityLabel}
              </span>
              <strong className="font-medium">{n.title}</strong>
              <span>{n.detail}</span>
              <span className="text-muted-foreground text-xs">{n.when}</span>
              {/* not next/link: its pushState does not update `:target`, which rings the card */}
              {n.href && (
                <a
                  href={n.href}
                  onClick={() => onOpenChange(false)}
                  className="w-fit font-medium underline"
                >
                  {labels.view}
                </a>
              )}
              {n.command && (
                <details>
                  <summary className="text-muted-foreground cursor-pointer py-1 text-xs">
                    {labels.command}
                  </summary>
                  <div className="flex items-center gap-2">
                    <code className="bg-muted flex-1 overflow-x-auto px-2 py-1 font-mono text-xs">
                      {n.command}
                    </code>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={`${labels.copy}: ${n.command}`}
                      onClick={() => copy(n.id, n.command as string)}
                    >
                      {copied === n.id ? (
                        <Check aria-hidden />
                      ) : (
                        <Copy aria-hidden />
                      )}
                    </Button>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
        <p role="status" className="sr-only">
          {copied ? labels.copied : ""}
        </p>
      </PopoverContent>
    </Popover>
  );
}
