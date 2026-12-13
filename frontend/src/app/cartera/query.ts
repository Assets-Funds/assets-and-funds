import { z } from "zod";
import { zPositionPage } from "@/lib/api/generated/zod.gen";

const assetClass = zPositionPage.shape.subtotals.element.shape.asset_class;
const kind = zPositionPage.shape.items.element.shape.instrument.shape.kind;

/** Sortable position columns (backend `sort` values); the first is the default. */
export const POSITION_SORTS = ["-value", "name", "-gain"] as const; // the fields `/positions` accepts

const schema = z.object({
  clase: assetClass.optional().catch(undefined),
  tipo: kind.optional().catch(undefined),
  entidad: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  orden: z.string().optional().catch(undefined),
});

/** Portfolio filters as they live in the URL. */
export type CarteraQuery = {
  clase?: z.infer<typeof assetClass>;
  /** Instrument kind; the backend has no such filter, so the page applies it. */
  tipo?: z.infer<typeof kind>;
  entidad?: string;
  q?: string;
  orden: string;
};

/**
 * Validates raw `searchParams` (untrusted); invalid values are dropped, never thrown.
 *
 * @param raw - Next.js `searchParams`.
 */
export function parseCarteraQuery(
  raw: Record<string, string | string[] | undefined>,
): CarteraQuery {
  const first = (v: string | string[] | undefined): string | undefined =>
    Array.isArray(v) ? v[0] : v;
  const p = schema.parse({
    clase: first(raw.clase),
    tipo: first(raw.tipo),
    entidad: first(raw.entidad),
    q: first(raw.q) || undefined,
    orden: first(raw.orden),
  });
  const orden = POSITION_SORTS.find((s) => s === p.orden) ?? POSITION_SORTS[0];
  return { ...p, orden };
}

/**
 * Builds a `/cartera` link keeping the current filters, with `changes` applied.
 * Defaults (first sort) are left out to keep URLs short.
 */
export function carteraHref(
  query: CarteraQuery,
  changes: Partial<CarteraQuery> = {},
): string {
  const next = { ...query, ...changes };
  const params = new URLSearchParams();
  if (next.clase) params.set("clase", next.clase);
  if (next.tipo) params.set("tipo", next.tipo);
  if (next.entidad) params.set("entidad", next.entidad);
  if (next.q) params.set("q", next.q);
  if (next.orden !== POSITION_SORTS[0]) params.set("orden", next.orden);
  const s = params.toString();
  return s ? `/cartera?${s}` : "/cartera";
}
