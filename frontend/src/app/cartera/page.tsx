import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount } from "@/components/finance/amount";
import { Delta } from "@/components/finance/delta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import type { Connection, Source } from "@/lib/api/generated";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import { getPrivacy } from "@/lib/preferences";
import {
  formatDateTime,
  formatQuantity,
  formatPercent,
  type Locale,
} from "@/lib/format";

import { carteraHref, parseCarteraQuery, type CarteraQuery } from "./query";

type T = Awaited<ReturnType<typeof getTranslations>>;

const STATUS_TONE: Record<Connection["status"], string> = {
  ok: "bg-positive-soft text-positive",
  "needs-reauth": "bg-warning-soft text-warning",
  degraded: "bg-warning-soft text-warning",
  error: "bg-negative-soft text-negative",
};

function SourceCell({
  source,
  asOf,
  connections,
  locale,
  t,
}: {
  source: Source;
  asOf: string;
  connections: readonly Connection[];
  locale: Locale;
  t: T;
}): React.JSX.Element {
  const conn = connections.find(
    (c) => c.provider_id === source.provider && c.channel === source.channel,
  );
  return (
    <div className="flex flex-col items-start gap-1">
      <span>{formatDateTime(asOf, locale)}</span>
      <span className="text-muted-foreground">
        {t(`channel.${source.channel}`)}
      </span>
      {conn && conn.status !== "ok" && (
        <Badge variant="outline" className={STATUS_TONE[conn.status]}>
          {t(`status.${conn.status}`)}
        </Badge>
      )}
    </div>
  );
}

function SortHead({
  field,
  label,
  query,
  t,
  className,
}: {
  field: string;
  label: string;
  query: CarteraQuery;
  t: T;
  className?: string;
}): React.JSX.Element {
  const desc = `-${field}`;
  const active =
    query.orden === field
      ? "ascending"
      : query.orden === desc
        ? "descending"
        : "none";
  // first click: the natural direction (text ascending, figures descending)
  const natural = field === "name" ? field : desc;
  const next =
    active === "none" ? natural : query.orden === field ? desc : field;
  return (
    <TableHead scope="col" aria-sort={active} className={className}>
      <Link
        href={carteraHref(query, { orden: next })}
        aria-label={t("sortBy", { column: label })}
        className="text-foreground no-underline hover:underline"
      >
        {label}
        {active === "ascending" ? " ↑" : active === "descending" ? " ↓" : ""}
      </Link>
    </TableHead>
  );
}

export default async function CarteraPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const query = parseCarteraQuery(await searchParams);
  const hidden = await getPrivacy();
  const [t, ta, locale, api] = [
    await getTranslations("portfolio"),
    await getTranslations("assetClass"),
    (await getLocale()) as Locale,
    await getApiClient(),
  ];
  const common = { provider: query.entidad, q: query.q };
  const result = await attempt(
    Promise.all([
      api.getPositions({
        ...common,
        asset_class: query.clase,
        sort: query.orden,
      }),
      api.getPositions(common), // without the class, so every tab shows its count
      api.getAccounts(common),
      api.getConnections(),
    ]),
  );
  if (!result.ok) {
    return (
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
      >
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <ApiErrorState error={result.error} />
      </main>
    );
  }
  const [positions, tabCounts, accounts, connections] = result.data;
  const filtered = Boolean(query.clase || query.entidad || query.q);
  const names = new Map(
    connections.items.map((c) => [c.provider_id, c.provider_name]),
  );

  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
    >
      <h1 className="font-serif text-4xl">{t("title")}</h1>

      <form
        method="get"
        action="/cartera"
        className="flex flex-wrap items-end gap-3"
      >
        {query.clase && (
          <input type="hidden" name="clase" value={query.clase} />
        )}
        {query.orden !== "-value" && (
          <input type="hidden" name="orden" value={query.orden} />
        )}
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
        <label className="flex flex-col gap-1 text-sm">
          {t("filters.search")}
          <Input
            type="search"
            name="q"
            defaultValue={query.q ?? ""}
            maxLength={100}
            className="w-64"
          />
        </label>
        <Button type="submit">{t("filters.submit")}</Button>
        {filtered && (
          <Link href="/cartera" className="self-center text-sm">
            {t("filters.clear")}
          </Link>
        )}
      </form>

      <nav
        aria-label={t("tabs.label")}
        className="flex flex-wrap gap-1 border-b"
      >
        {[
          { key: undefined, label: t("tabs.all"), count: tabCounts.total },
          ...tabCounts.subtotals.map((x) => ({
            key: x.asset_class,
            label: ta(x.asset_class),
            count: x.count,
          })),
        ].map((tab) => (
          <Link
            key={tab.key ?? "all"}
            href={carteraHref(query, { clase: tab.key })}
            aria-current={query.clase === tab.key ? "page" : undefined}
            className="text-foreground hover:bg-muted aria-[current=page]:border-primary -mb-px border-b-2 border-transparent px-3 py-2 text-sm no-underline aria-[current=page]:font-medium"
          >
            {tab.label} ({tab.count})
          </Link>
        ))}
      </nav>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-2xl">
            {t("positions")}
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            {t("positionsTotal")}:{" "}
            <Amount
              value={positions.total_value}
              locale={locale}
              hidden={hidden}
            />
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableCaption className="sr-only">{t("positions")}</TableCaption>
            <TableHeader>
              <TableRow>
                <SortHead
                  field="name"
                  label={t("cols.instrument")}
                  query={query}
                  t={t}
                />
                <TableHead scope="col">{t("cols.provider")}</TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.quantity")}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.price")}
                </TableHead>
                <SortHead
                  field="value"
                  label={t("cols.value")}
                  query={query}
                  t={t}
                  className="text-right"
                />
                <TableHead scope="col" className="text-right">
                  {t("cols.weight")}
                </TableHead>
                <SortHead
                  field="gain"
                  label={t("cols.gain")}
                  query={query}
                  t={t}
                  className="text-right"
                />
                <TableHead scope="col">{t("cols.asOf")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8}>{t("empty")}</TableCell>
                </TableRow>
              )}
              {positions.items.map((p) => (
                <TableRow
                  key={`${p.account_id}-${p.instrument.isin ?? p.instrument.symbol}`}
                >
                  <TableHead
                    scope="row"
                    className="max-w-xs font-medium whitespace-normal"
                  >
                    {p.instrument.name}
                    <span className="text-muted-foreground block font-normal">
                      {[
                        p.instrument.isin ?? p.instrument.symbol ?? t("noIsin"),
                        p.instrument.kind === "stock"
                          ? null
                          : p.instrument.sri === null
                            ? t("noSri")
                            : t("sri", { value: p.instrument.sri }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </TableHead>
                  <TableCell>
                    {names.get(p.provider_id) ?? p.provider_id}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {hidden ? "••••" : formatQuantity(p.quantity, locale)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount value={p.price} locale={locale} hidden={hidden} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount
                      value={p.value_eur}
                      locale={locale}
                      hidden={hidden}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatPercent(p.weight, locale)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Delta
                      gain={p.unrealized_gain}
                      locale={locale}
                      hidden={hidden}
                    />
                  </TableCell>
                  <TableCell>
                    <SourceCell
                      source={p.source}
                      asOf={p.as_of}
                      connections={connections.items}
                      locale={locale}
                      t={t}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-2xl">{t("cash")}</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableCaption className="sr-only">{t("cash")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("cols.account")}</TableHead>
                <TableHead scope="col">{t("cols.provider")}</TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.balance")}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.rate")}
                </TableHead>
                <TableHead scope="col">{t("cols.asOf")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5}>{t("noCash")}</TableCell>
                </TableRow>
              )}
              {accounts.items.map((a) => (
                <TableRow key={a.id}>
                  <TableHead
                    scope="row"
                    className="font-medium whitespace-normal"
                  >
                    {a.name}
                    {a.iban_masked && (
                      <span className="text-muted-foreground block font-mono font-normal">
                        {a.iban_masked}
                      </span>
                    )}
                  </TableHead>
                  <TableCell>
                    {names.get(a.provider_id) ?? a.provider_id}
                  </TableCell>
                  <TableCell className="text-right whitespace-normal">
                    <Amount value={a.balance} locale={locale} hidden={hidden} />
                    {a.balance.currency !== a.balance_eur.currency && (
                      <span className="text-muted-foreground block">
                        <Amount
                          value={a.balance_eur}
                          locale={locale}
                          hidden={hidden}
                        />
                      </span>
                    )}
                    {a.source.channel === "psd2" && (
                      <p className="bg-warning-soft text-warning mt-2 ml-auto flex max-w-64 items-start gap-1.5 p-2 text-left text-xs">
                        <AlertTriangle
                          className="mt-0.5 size-3.5 shrink-0"
                          aria-hidden
                        />
                        <span>
                          {t("psd2Warning", {
                            when: formatDateTime(a.as_of, locale),
                          })}
                        </span>
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {a.interest_rate.effective !== null
                      ? formatPercent(a.interest_rate.effective, locale)
                      : t("rateNone")}
                    {a.interest_rate.configured !== null && (
                      <span className="text-muted-foreground block">
                        {t("rateConfigured", {
                          value: formatPercent(
                            a.interest_rate.configured,
                            locale,
                          ),
                        })}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <SourceCell
                      source={a.source}
                      asOf={a.as_of}
                      connections={connections.items}
                      locale={locale}
                      t={t}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
