"use client";

import { Eye, EyeOff } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { togglePrivacy } from "@/app/actions";
import { Button } from "@/components/ui/button";

// longer than the 250 ms fade, so the new figures have mounted and finished it
const SWITCH_MS = 600;

/**
 * Header button of privacy mode. Icon and label name the action, not the current state.
 *
 * @param hidden - Whether amounts are hidden now.
 * @param label - Name of the action.
 */
export function PrivacyToggle({
  hidden,
  label,
}: {
  hidden: boolean;
  label: string;
}): React.JSX.Element {
  const previous = useRef(hidden);
  // added in the commit that brings the new figures, so the old ones never replay the fade
  useLayoutEffect(() => {
    if (previous.current === hidden) return;
    previous.current = hidden;
    const root = document.documentElement;
    root.classList.add("privacy-switch");
    window.setTimeout(() => root.classList.remove("privacy-switch"), SWITCH_MS);
  }, [hidden]);
  return (
    <form action={togglePrivacy}>
      <Button
        type="submit"
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
      >
        {hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
      </Button>
    </form>
  );
}
