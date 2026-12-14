"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/** Switches between light and dark; both icons are in the HTML and CSS picks one, so there is no hydration flash. */
export function ThemeToggle({ label }: { label: string }): React.JSX.Element {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={() => {
        // `theme-fade` (globals.css) turns colour changes into a short transition, only for this switch
        const root = document.documentElement;
        root.classList.add("theme-fade");
        setTheme(resolvedTheme === "dark" ? "light" : "dark");
        window.setTimeout(() => root.classList.remove("theme-fade"), 400);
      }}
    >
      <Sun
        className="hidden dark:block dark:animate-[icon-spin_300ms_ease-out]"
        aria-hidden
      />
      <Moon
        className="animate-[icon-spin_300ms_ease-out] dark:hidden"
        aria-hidden
      />
    </Button>
  );
}
