"use client";

import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect } from "react";
import { isDarkAt } from "@/lib/theme-schedule";

/**
 * While the theme is `auto` (nobody picked light or dark by hand), keeps the `dark` class on
 * `<html>` in step with the schedule (dark from 20:00 to 08:00 UTC), checking once a minute.

 * It also keeps the browser's `theme-color` equal to the page background.
 */
export function ThemeSchedule(): null {
  const { theme } = useTheme();
  const pathname = usePathname(); // a navigation renders the default meta again
  useEffect(() => {
    const root = document.documentElement;
    const sync = (): void => {
      const color = getComputedStyle(root).getPropertyValue("--background");
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", color.trim());
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [pathname]);
  useEffect(() => {
    if (theme !== "auto") return;
    const apply = (): void => {
      document.documentElement.classList.toggle("dark", isDarkAt(new Date()));
    };
    // after next-themes has applied its own classes, which removes `dark`
    const first = window.setTimeout(apply);
    const id = window.setInterval(apply, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [theme]);
  return null;
}
