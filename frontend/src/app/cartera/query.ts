import { z } from "zod";
import { zPositionPage } from "@/lib/api/generated/zod.gen";

const assetClass = zPositionPage.shape.subtotals.element.shape.asset_class;
const kind = zPositionPage.shape.items.element.shape.instrument.shape.kind;

/** Sortable position fields; `-` before a field means descending. */
export const POSITION_FIELDS = [
  "name",
  "kind",
  "provider",
  "value",
  "weight",
  "gain",
  "as_of",
] as const;
/** The position fields `/positions` sorts itself; the page sorts the rest. */
export const BACKEND_POSITION_FIELDS: readonly string[] = [
  "name",
  "value",
  "gain",
];
/** Sortable cash account fields (the backend does not sort accounts). */
export const CASH_FIELDS = [
  "name",
  "provider",
  "balance",
  "rate",
  "as_of",
] as const;
const DEFAULT_ORDER = "-value";
/** Rows per page, in both Positions and Cash accounts. */
export const PAGE_SIZE = 15;

/**
 * One page of `items` (1-based); a page past the end falls back to the last one.
 *
 * @param items - All rows, already in display order.
 * @param page - Requested page.
 */
export function paginate<T>(
  items: readonly T[],
  page: number,
): { rows: readonly T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  return {
    rows: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    pages,
  };
}

function validOrder(
  raw: string | undefined,
  fields: readonly string[],
): string | undefined {
  return raw && fields.includes(raw.replace(/^-/, "")) ? raw : undefined;
}

const schema = z.object({
  clase: assetClass.optional().catch(undefined),
  tipo: kind.optional().catch(undefined),
  entidad: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  activo: z.string().trim().max(100).optional().catch(undefined),
  resultado: z.enum(["ganancia", "perdida"]).optional().catch(undefined),
  orden: z.string().optional().catch(undefined),
  cuentas: z.string().optional().catch(undefined),
  pagina: z.coerce.number().int().min(1).optional().catch(undefined),
  pc: z.coerce.number().int().min(1).optional().catch(undefined),
});

/** Portfolio filters as they live in the URL. */
export type CarteraQuery = {
  clase?: z.infer<typeof assetClass>;
  /** Instrument kind; the backend has no such filter, so the page applies it. */
  tipo?: z.infer<typeof kind>;
  entidad?: string;
  q?: string;
  /** Position key of one instrument (see `positionKey`). */
  activo?: string;
  /** Only gains or only losses. */
  resultado?: "ganancia" | "perdida";
  /** Position sort: `field` or `-field`; defaults to `-value`. */
  orden: string;
  /** Cash account sort; `undefined` keeps the backend order. */
  cuentas?: string;
  /** Positions page, from 1. */
  pagina: number;
  /** Cash accounts page, from 1. */
  pc: number;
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
    activo: first(raw.activo) || undefined,
    resultado: first(raw.resultado),
    orden: first(raw.orden),
    cuentas: first(raw.cuentas),
    pagina: first(raw.pagina),
    pc: first(raw.pc),
  });
  return {
    ...p,
    orden: validOrder(p.orden, POSITION_FIELDS) ?? DEFAULT_ORDER,
    cuentas: validOrder(p.cuentas, CASH_FIELDS),
    pagina: p.pagina ?? 1,
    pc: p.pc ?? 1,
  };
}

/**
 * Builds a `/cartera` link keeping the current filters, with `changes` applied.
 * Defaults (first sort) are left out to keep URLs short.
 */
export function carteraHref(
  query: CarteraQuery,
  changes: Partial<CarteraQuery> = {},
): string {
  // a change to what a table shows sends that table back to its first page
  const next = { ...query, ...changes };
  const resets = (keys: readonly string[]): boolean =>
    keys.some((k) => k in changes);
  if (
    !("pagina" in changes) &&
    resets(["clase", "tipo", "entidad", "q", "orden", "activo", "resultado"])
  )
    next.pagina = 1;
  if (!("pc" in changes) && resets(["entidad", "q", "cuentas"])) next.pc = 1;
  const params = new URLSearchParams();
  if (next.clase) params.set("clase", next.clase);
  if (next.tipo) params.set("tipo", next.tipo);
  if (next.entidad) params.set("entidad", next.entidad);
  if (next.q) params.set("q", next.q);
  if (next.activo) params.set("activo", next.activo);
  if (next.resultado) params.set("resultado", next.resultado);
  if (next.orden !== DEFAULT_ORDER) params.set("orden", next.orden);
  if (next.cuentas) params.set("cuentas", next.cuentas);
  if (next.pagina > 1) params.set("pagina", String(next.pagina));
  if (next.pc > 1) params.set("pc", String(next.pc));
  const s = params.toString();
  return s ? `/cartera?${s}` : "/cartera";
}
