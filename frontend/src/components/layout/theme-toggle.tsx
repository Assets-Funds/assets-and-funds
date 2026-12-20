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
 * Settings rows that pick the light, dark or scheduled theme.
 *
 * @param label - Accessible name of the group.
 * @param labels - Visible name of each option.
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
    <div role="group" aria-label={label} className="flex flex-col">
      {OPTIONS.map(({ value, Icon }) => (
        <Button
          key={value}
          variant="ghost"
          aria-pressed={mounted && theme === value}
          className="aria-pressed:bg-muted h-10 w-full justify-start gap-3 px-3"
          onClick={() => {
            // `theme-fade` (globals.css) turns colour changes into a short transition
            const root = document.documentElement;
            root.classList.add("theme-fade");
            setTheme(value);
            window.setTimeout(() => root.classList.remove("theme-fade"), 400);
          }}
        >
          <Icon aria-hidden />
          {labels[value]}
        </Button>
      ))}
    </div>
  );
}
