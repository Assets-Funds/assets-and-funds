import { z } from "zod";

/** Tabs of the screen, in display order; the first is the default. */
export const VISTAS = [
  "ordenes",
  "movimientos",
  "retenciones",
  "ganancias",
] as const;
export type Vista = (typeof VISTAS)[number];

/** Movement sorts the backend accepts (`/movements`); the first is the default. */
export const MOVEMENT_SORTS = [
  "-booking_date",
  "booking_date",
  "-amount",
  "amount",
] as const;

/** Rows per page, in every tab. */
export const PAGE_SIZE = 15;

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .catch(undefined);

const schema = z.object({
  vista: z.enum(VISTAS).catch(VISTAS[0]),
  entidad: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  desde: date,
  hasta: date,
  estado: z
    .enum(["completed", "in-progress", "cancelled"])
    .optional()
    .catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  orden: z.enum(MOVEMENT_SORTS).catch(MOVEMENT_SORTS[0]),
  pagina: z.coerce.number().int().min(1).max(10_000).catch(1),
});

/** Operations filters as they live in the URL. */
export type OperacionesQuery = z.infer<typeof schema>;

/**
 * Validates raw `searchParams` (untrusted); invalid values fall back to defaults, never throw.
 *
 * @param raw - Next.js `searchParams`.
 */
export function parseOperacionesQuery(
  raw: Record<string, string | string[] | undefined>,
): OperacionesQuery {
  const first = (v: string | string[] | undefined): string | undefined =>
    (Array.isArray(v) ? v[0] : v) || undefined;
  return schema.parse({
    vista: first(raw.vista),
    entidad: first(raw.entidad),
    desde: first(raw.desde),
    hasta: first(raw.hasta),
    estado: first(raw.estado),
    q: first(raw.q),
    orden: first(raw.orden),
    pagina: first(raw.pagina),
  });
}

/**
 * Builds an `/operaciones` link with `changes` applied. Defaults are left out, and the
 * page goes back to 1 unless `changes` sets it.
 */
export function operacionesHref(
  query: OperacionesQuery,
  changes: Partial<OperacionesQuery> = {},
): string {
  const next = { ...query, pagina: 1, ...changes };
  const params = new URLSearchParams();
  if (next.vista !== VISTAS[0]) params.set("vista", next.vista);
  for (const key of ["entidad", "desde", "hasta", "estado", "q"] as const) {
    const value = next[key];
    if (value) params.set(key, value);
  }
  if (next.orden !== MOVEMENT_SORTS[0]) params.set("orden", next.orden);
  if (next.pagina > 1) params.set("pagina", String(next.pagina));
  const s = params.toString();
  return s ? `/operaciones?${s}` : "/operaciones";
}
