"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";
import { isDarkAt } from "@/lib/theme-schedule";

/**
 * While the theme is `auto` (nobody picked light or dark by hand), keeps the `dark` class on
 * `<html>` in step with the schedule (dark from 20:00 to 08:00 UTC), checking once a minute.
 */
export function ThemeSchedule(): null {
  const { theme } = useTheme();
  useEffect(() => {
    if (theme !== "auto") return;
    const apply = (): void => {
      document.documentElement.classList.toggle("dark", isDarkAt(new Date()));
    };
    apply();
    const id = window.setInterval(apply, 60_000);
    return () => window.clearInterval(id);
  }, [theme]);
  return null;
}
