/** What to show and copy for an IBAN. */
export interface IbanView {
  /** Text to display. */
  shown: string;
  /** Text the copy button puts on the clipboard. */
  copy: string;
}

/**
 * Short view of an IBAN: only the last four characters, shown and copied. The complete IBAN
 * never travels with the page; it is fetched on demand when the details open.
 *
 * @param iban - IBAN as the API gives it (masked).
 * @returns The text to display and to copy.
 */
export function ibanView(iban: string): IbanView {
  const last4 = iban.replace(/\s/g, "").slice(-4);
  return { shown: `•••• ${last4}`, copy: last4 };
}
