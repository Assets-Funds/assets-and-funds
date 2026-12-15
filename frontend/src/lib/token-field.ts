/** Characters of the token left readable, so the user can tell which one they pasted. */
export const VISIBLE_CHARS = 5;
const MASK = "▪"; // the square of privacy mode (`maskMoney`)

/**
 * Turn what the user pasted into the bare token: `ey…` and `Bearer ey…` are both valid, and
 * line breaks or spaces picked up while copying are dropped.
 *
 * @param raw - Text as pasted or typed.
 * @returns The token without the `Bearer` prefix nor any whitespace.
 */
export function normalizeToken(raw: string): string {
  return raw.replace(/^\s*bearer\s+/i, "").replace(/\s+/g, "");
}

/**
 * Show the first {@link VISIBLE_CHARS} characters and hide the rest behind squares.
 *
 * @param token - Normalized token.
 */
export function maskToken(token: string): string {
  return (
    token.slice(0, VISIBLE_CHARS) +
    MASK.repeat(Math.max(0, token.length - VISIBLE_CHARS))
  );
}

/**
 * Apply an edit made on the masked text to the real token. The masked and real texts have
 * the same length, so what changed between `before` and `after` (shared start and end kept)
 * is the slice typed, pasted or deleted.
 *
 * @param token - Real token before the edit.
 * @param before - Masked text before the edit.
 * @param after - Masked text after the edit, as the input reports it.
 * @returns The normalized token after the edit.
 */
export function applyTokenEdit(
  token: string,
  before: string,
  after: string,
): string {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const inserted = after.slice(start, after.length - end);
  return normalizeToken(
    token.slice(0, start) + inserted + token.slice(token.length - end),
  );
}
