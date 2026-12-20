"use client";

import { Clock, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

const OPTIONS = [
  { value: "light", Icon: Sun },
  { value: "dark", Icon: Moon },
  { value: "auto", Icon: Clock },
] as const;

const neverChanges = (): (() => void) => () => undefined;

/**
 * Settings row with one segmented control: light, dark or scheduled theme.
 *
 * @param label - Visible name of the control.
 * @param labels - Accessible name and tooltip of each option.
 */
export function ThemeToggle({
  label,
  labels,
}: {
  label: string;
  labels: Record<(typeof OPTIONS)[number]["value"], string>;
}): React.JSX.Element {
  const { theme, setTheme } = useTheme();
  // the server does not know the stored choice: mark it only once in the browser
  const mounted = useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
  return (
    <div className="flex h-12 items-center justify-between gap-3 pr-1 pl-3">
      <span aria-hidden className="text-sm font-medium">
        {label}
      </span>
      <div role="group" aria-label={label} className="flex border">
        {OPTIONS.map(({ value, Icon }) => (
          <Button
            key={value}
            variant="ghost"
            aria-label={labels[value]}
            title={labels[value]}
            aria-pressed={mounted && theme === value}
            className="aria-pressed:bg-muted size-10 p-0"
            onClick={() => {
              // `theme-fade` (globals.css) turns colour changes into a short transition
              const root = document.documentElement;
              root.classList.add("theme-fade");
              setTheme(value);
              window.setTimeout(() => root.classList.remove("theme-fade"), 400);
            }}
          >
            <Icon aria-hidden />
          </Button>
        ))}
      </div>
    </div>
  );
}
