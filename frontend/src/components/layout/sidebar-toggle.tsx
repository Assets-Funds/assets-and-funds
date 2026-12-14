"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * Button that shows or hides the sidebar. The state lives in `data-sidebar` on `<html>` (the
 * sidebar animates from CSS) and in a cookie, which the server reads so the page loads in the
 * same state.
 *
 * @param initialCollapsed - State read from the cookie on the server.
 * @param labels - Accessible names for each action.
 */
export function SidebarToggle({
  initialCollapsed,
  labels,
}: {
  initialCollapsed: boolean;
  labels: { hide: string; show: string };
}): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = (): void => {
    const next = !collapsed;
    setCollapsed(next);
    document.documentElement.dataset.sidebar = next ? "collapsed" : "open";
    document.cookie = `sidebar=${next ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="group/toggle aria-expanded:hover:bg-muted -ml-4 hidden h-full w-14 rounded-none transition-[background-color,transform] duration-150 active:scale-90 aria-expanded:bg-transparent motion-reduce:transition-none lg:inline-flex"
      aria-expanded={!collapsed}
      aria-controls="sidebar"
      aria-label={collapsed ? labels.show : labels.hide}
      onClick={toggle}
    >
      {collapsed ? (
        <PanelLeftOpen
          aria-hidden
          className="transition-transform duration-200 group-hover/toggle:translate-x-0.5 motion-reduce:transition-none"
        />
      ) : (
        <PanelLeftClose
          aria-hidden
          className="transition-transform duration-200 group-hover/toggle:-translate-x-0.5 motion-reduce:transition-none"
        />
      )}
    </Button>
  );
}
