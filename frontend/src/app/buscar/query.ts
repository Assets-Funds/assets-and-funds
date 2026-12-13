import { z } from "zod";

const schema = z.object({
  q: z.string().trim().max(100).catch(""),
});

/** Results shown per group; each group links to its own screen for the rest. */
export const GROUP_SIZE = 5;

/**
 * Reads the search text from raw `searchParams` (untrusted); never throws.
 *
 * @param raw - Next.js `searchParams`.
 * @returns The trimmed query, empty when missing or invalid.
 */
export function parseBuscarQuery(
  raw: Record<string, string | string[] | undefined>,
): string {
  const q = Array.isArray(raw.q) ? raw.q[0] : raw.q;
  return schema.parse({ q }).q;
}
