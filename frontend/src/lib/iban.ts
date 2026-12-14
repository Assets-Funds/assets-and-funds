/** What to show and copy for an IBAN. */
export interface IbanView {
  /** Text to display. */
  shown: string;
  /** Text the copy button puts on the clipboard. */
  copy: string;
}

/**
 * Decides how an IBAN is shown. The short view and privacy mode only ever expose the last four
 * characters. The full view shows the whole string, and copies it only when it is complete: the
 * API currently returns it masked, so then the last four are shown and copied.
 *
 * @param iban - IBAN as received, complete or masked with `•`.
 * @param full - Whether the full view is wanted (details open).
 * @param hidden - Privacy mode.
 * @returns The text to display and to copy.
 */
export function ibanView(
  iban: string,
  full: boolean,
  hidden: boolean,
): IbanView {
  const compact = iban.replace(/\s/g, "");
  const last4 = compact.slice(-4);
  const short = { shown: `•••• ${last4}`, copy: last4 };
  if (hidden || !full) return short;
  // shortcut: the backend masks the IBAN, so the full view is the masked string until it exposes the real one
  return compact.includes("•")
    ? { shown: iban, copy: last4 }
    : { shown: iban, copy: compact };
}
