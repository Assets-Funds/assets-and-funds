import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import { formatBytes, formatDateTime, type Locale } from "@/lib/format";
import {
  documentosHref,
  KINDS,
  PAGE_SIZE,
  parseDocumentosQuery,
} from "./query";

/** `2026-12` becomes a month name; anything else (a year, free text) is shown as it comes. */
function formatPeriod(period: string, locale: Locale): string {
  if (!/^\d{4}-\d{2}$/.test(period)) return period;
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${period}-01T00:00:00Z`));
}

export default async function DocumentosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const query = parseDocumentosQuery(await searchParams);
  const [t, locale, api] = [
    await getTranslations("documents"),
    (await getLocale()) as Locale,
    await getApiClient(),
  ];
  const result = await attempt(
    Promise.all([
      api.getDocuments({
        kind: query.tipo,
        provider: query.entidad,
        // the contract does not list the sort fields; the default order is left to the backend
        sort: query.orden === "created_at" ? query.orden : undefined,
        page: query.pagina,
        page_size: PAGE_SIZE,
      }),
      api.getConnections(),
    ]),
  );
  const title = <h1 className="font-serif text-4xl">{t("title")}</h1>;
  if (!result.ok) {
    return (
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
      >
        {title}
        <ApiErrorState error={result.error} />
      </main>
    );
  }
  const [page, connections] = result.data;
  const names = new Map(
    connections.items.map((c) => [c.provider_id, c.provider_name]),
  );
  const filtered = Boolean(query.tipo || query.entidad);
  const pages = Math.max(1, Math.ceil(page.total / PAGE_SIZE));
  const asc = query.orden === "created_at";

  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
    >
      {title}
      <p className="text-muted-foreground max-w-prose text-sm">{t("intro")}</p>

      <form
        method="get"
        action="/documentos"
        className="flex flex-wrap items-end gap-3"
      >
        {asc && <input type="hidden" name="orden" value={query.orden} />}
        <label className="flex flex-col gap-1 text-sm">
          {t("filters.kind")}
          <select
            name="tipo"
            defaultValue={query.tipo ?? ""}
            className="border-input bg-background h-8 border px-2 text-sm"
          >
            <option value="">{t("filters.allKinds")}</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("filters.provider")}
          <select
            name="entidad"
            defaultValue={query.entidad ?? ""}
            className="border-input bg-background h-8 border px-2 text-sm"
          >
            <option value="">{t("filters.allProviders")}</option>
            {[...names].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">{t("filters.submit")}</Button>
        {filtered && (
          <Link
            href={documentosHref({
              ...query,
              tipo: undefined,
              entidad: undefined,
            })}
            className="self-center text-sm"
          >
            {t("filters.clear")}
          </Link>
        )}
      </form>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-2xl">{t("list")}</CardTitle>
          <p className="text-muted-foreground text-sm">
            {t("count", { count: page.total })}
          </p>
          {page.items.length > 0 && (
            <p role="note" className="bg-muted p-2 text-sm">
              {t("downloadNote")}
            </p>
          )}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {page.items.length === 0 ? (
            <p className="text-muted-foreground py-6 text-sm">
              {filtered || page.total > 0 ? (
                <>
                  {t("emptyFiltered")}{" "}
                  <Link href={documentosHref(query, { pagina: 1 })}>
                    {t("backToStart")}
                  </Link>
                </>
              ) : (
                t("empty")
              )}
            </p>
          ) : (
            <Table>
              <TableCaption className="sr-only">{t("list")}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead
                    scope="col"
                    aria-sort={asc ? "ascending" : "descending"}
                  >
                    <Link
                      href={documentosHref(query, {
                        orden: asc ? "-created_at" : "created_at",
                      })}
                      aria-label={t("sortBy", { column: t("cols.added") })}
                      className="text-foreground no-underline hover:underline"
                    >
                      {t("cols.added")}
                      {asc ? " ↑" : " ↓"}
                    </Link>
                  </TableHead>
                  <TableHead scope="col">{t("cols.kind")}</TableHead>
                  <TableHead scope="col">{t("cols.provider")}</TableHead>
                  <TableHead scope="col">{t("cols.period")}</TableHead>
                  <TableHead scope="col">{t("cols.format")}</TableHead>
                  <TableHead scope="col" className="text-right">
                    {t("cols.size")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="whitespace-nowrap">
                      {formatDateTime(d.created_at, locale)}
                    </TableCell>
                    <TableCell>{t(`kind.${d.kind}`)}</TableCell>
                    <TableCell>
                      {names.get(d.provider_id) ?? d.provider_id}
                    </TableCell>
                    <TableCell>
                      {d.period ? formatPeriod(d.period, locale) : "—"}
                    </TableCell>
                    <TableCell>{d.media_type}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatBytes(d.size_bytes, locale)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {pages > 1 && (
            <nav
              aria-label={t("pagination.label")}
              className="flex items-center justify-between gap-4 pt-4 text-sm"
            >
              {query.pagina > 1 ? (
                <Link
                  href={documentosHref(query, {
                    pagina: Math.min(query.pagina - 1, pages),
                  })}
                  rel="nofollow"
                >
                  {t("pagination.previous")}
                </Link>
              ) : (
                <span aria-disabled="true" className="text-muted-foreground">
                  {t("pagination.previous")}
                </span>
              )}
              <span>
                {t("pagination.status", {
                  page: query.pagina,
                  pages,
                  total: page.total,
                })}
              </span>
              {query.pagina < pages ? (
                <Link
                  href={documentosHref(query, { pagina: query.pagina + 1 })}
                  rel="nofollow"
                >
                  {t("pagination.next")}
                </Link>
              ) : (
                <span aria-disabled="true" className="text-muted-foreground">
                  {t("pagination.next")}
                </span>
              )}
            </nav>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
