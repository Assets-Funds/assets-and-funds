"use client";

import { Eye, EyeOff } from "lucide-react";
import { togglePrivacy } from "@/app/actions";
import { Button } from "@/components/ui/button";

// longer than the 250 ms fade, so the new figures have mounted and finished it
const SWITCH_MS = 600;

/** Flips privacy mode and lets the figures fade only for that change. */
async function toggle(): Promise<void> {
  const root = document.documentElement;
  root.classList.add("privacy-switch");
  try {
    await togglePrivacy();
  } finally {
    window.setTimeout(() => root.classList.remove("privacy-switch"), SWITCH_MS);
  }
}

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
  return (
    <form action={toggle}>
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
