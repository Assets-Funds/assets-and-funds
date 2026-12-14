import { z } from "zod";

/** Document kinds the backend knows, as the `kind` filter takes them. */
export const KINDS = [
  "morningstar-xray",
  "tax-report",
  "cost-report",
  "mifid-report",
  "statement",
] as const;

/** Rows per page. */
export const PAGE_SIZE = 25;

const schema = z.object({
  tipo: z.enum(KINDS).optional().catch(undefined),
  entidad: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  orden: z.enum(["-created_at", "created_at"]).catch("-created_at"),
  pagina: z.coerce.number().int().min(1).max(10_000).catch(1),
});

/** Documents filters as they live in the URL. */
export type DocumentosQuery = z.infer<typeof schema>;

/**
 * Validates raw `searchParams` (untrusted); invalid values fall back to defaults, never throw.
 *
 * @param raw - Next.js `searchParams`.
 */
export function parseDocumentosQuery(
  raw: Record<string, string | string[] | undefined>,
): DocumentosQuery {
  const first = (v: string | string[] | undefined): string | undefined =>
    (Array.isArray(v) ? v[0] : v) || undefined;
  return schema.parse({
    tipo: first(raw.tipo),
    entidad: first(raw.entidad),
    orden: first(raw.orden),
    pagina: first(raw.pagina),
  });
}

/** Builds a `/documentos` link with `changes` applied; defaults are left out and the page resets to 1 unless set. */
export function documentosHref(
  query: DocumentosQuery,
  changes: Partial<DocumentosQuery> = {},
): string {
  const next = { ...query, pagina: 1, ...changes };
  const params = new URLSearchParams();
  if (next.tipo) params.set("tipo", next.tipo);
  if (next.entidad) params.set("entidad", next.entidad);
  if (next.orden !== "-created_at") params.set("orden", next.orden);
  if (next.pagina > 1) params.set("pagina", String(next.pagina));
  const s = params.toString();
  return s ? `/documentos?${s}` : "/documentos";
}
