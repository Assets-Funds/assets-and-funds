/** Hour (UTC) at which dark mode starts when the theme follows the schedule. */
export const DARK_FROM_UTC = 20;
/** Hour (UTC) at which dark mode ends when the theme follows the schedule. */
export const DARK_UNTIL_UTC = 8;

/**
 * Whether the scheduled theme is dark at a given moment: from 20:00 to 08:00 UTC.
 *
 * @param now - Moment to check.
 * @returns `true` during the dark window.
 */
export function isDarkAt(now: Date): boolean {
  const h = now.getUTCHours();
  return h >= DARK_FROM_UTC || h < DARK_UNTIL_UTC;
}
