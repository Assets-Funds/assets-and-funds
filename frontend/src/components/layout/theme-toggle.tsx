"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

/** Settings row that switches between light and dark; both icons are in the HTML and CSS picks one, so there is no hydration flash. */
export function ThemeToggle({
  labels,
}: {
  labels: { light: string; dark: string };
}): React.JSX.Element {
  const { setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      className="h-10 w-full justify-start gap-3 px-3"
      onClick={() => {
        // `theme-fade` (globals.css) turns colour changes into a short transition, only for this switch
        const root = document.documentElement;
        root.classList.add("theme-fade");
        // the class on <html> is the truth: the theme itself may be `auto`
        setTheme(root.classList.contains("dark") ? "light" : "dark");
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
      {/* names the mode you switch to; CSS picks the one to show, as with the icons */}
      <span className="dark:hidden">{labels.dark}</span>
      <span className="hidden dark:inline">{labels.light}</span>
    </Button>
  );
}
