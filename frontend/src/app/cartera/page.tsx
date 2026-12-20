import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { CopyIsin } from "@/components/finance/copy-isin";
import { AccountIban } from "@/components/finance/account-iban";
import { ibanView } from "@/lib/iban";
import { ibanOf } from "@/lib/iban-vault";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount, Masked } from "@/components/finance/amount";
import { Delta } from "@/components/finance/delta";
import { ProviderLead } from "@/components/finance/provider-mark";
import { Badge } from "@/components/ui/badge";
import { ClearFilters } from "@/components/finance/clear-filters";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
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
import type {
  Account,
  Connection,
  Position,
  Source,
} from "@/lib/api/generated";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { getApiClient } from "@/lib/api/client";
import { providerInstrumentUrl, yahooFinanceUrl } from "@/lib/instruments";
import { providerNameEntries, troubledProviders } from "@/lib/providers";
import { Psd2Notice } from "@/components/layout/psd2-notice";
import { attempt } from "@/lib/api/errors";
import { HoverTip } from "@/components/ui/hover-tip";
import {
  ColumnFilter,
  type FilterOption,
} from "@/components/finance/column-filter";
import { TabBar } from "@/components/finance/tab-bar";
import { ExpandableRow } from "@/components/finance/expandable-row";
import {
  PriceHistoryChart,
  type PriceHistoryLabels,
} from "@/components/finance/price-history-chart";
import { PRICE_RANGES } from "@/lib/price-ranges";
import { InteractivePie } from "@/components/finance/interactive-pie";
import { valueByKind } from "@/lib/mix";
import { Pagination } from "@/components/finance/pagination";
import { mergeRetentions } from "@/lib/cash";
import { parseCashRates, weightedRate, withKnownRates } from "@/lib/rates";
import { ratio, sumDecimals } from "@/lib/decimal";
import { sortRows, type SortColumn } from "@/lib/sort";
import { getPrivacy } from "@/lib/preferences";
import {
  formatDateTime,
  formatPercent,
  formatQuantity,
  maskQuantity,
  type Locale,
} from "@/lib/format";

import {
  BACKEND_POSITION_FIELDS,
  carteraHref,
  paginate,
  parseCarteraQuery,
  type CarteraQuery,
} from "./query";
import { InstrumentLink } from "@/components/finance/instrument-link";
import { KindIcon } from "@/components/finance/kind-icon";
import { PiggyBank, Wallet } from "lucide-react";
import { Fragment } from "react";
import { computeKindWeights, positionKey } from "./weights";

type T = Awaited<ReturnType<typeof getTranslations>>;

const STATUS_TONE: Record<Connection["status"], string> = {
  ok: "bg-positive-soft text-positive",
  "needs-reauth": "bg-warning-soft text-warning",
  degraded: "bg-warning-soft text-warning",
  error: "bg-negative-soft text-negative",
};

/** ISIN with a copy button, or the symbol / a "no ISIN" note when there is none. */
function IsinText({
  instrument,
  t,
}: {
  instrument: { isin: string | null; symbol: string | null };
  t: T;
}): React.ReactNode {
  return instrument.isin ? (
    <CopyIsin
      value={instrument.isin}
      labels={{ copy: t("copyIsin"), copied: t("isinCopied") }}
    />
  ) : (
    (instrument.symbol ?? t("noIsin"))
  );
}

/** Link to the page of the instrument at its provider, or to Yahoo Finance when it has none. */
function PositionLink({
  position: { instrument, provider_id },
  provider,
  t,
}: {
  position: Position;
  provider: string;
  t: T;
}): React.ReactNode {
  const page = providerInstrumentUrl(provider_id, instrument);
  const url = page ?? yahooFinanceUrl(instrument);
  return url ? (
    <InstrumentLink
      url={url}
      label={page ? t("providerLink", { provider }) : t("yahooLink")}
      name={instrument.name}
    />
  ) : null;
}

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
      <HoverTip tip={formatDateTime(asOf, locale)}>
        <span className="underline decoration-dotted underline-offset-4">
          {t(`channel.${source.channel}`)}
        </span>
      </HoverTip>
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
  param = "orden",
  text = false,
  t,
  className,
  filter,
}: {
  field: string;
  label: string;
  query: CarteraQuery;
  /** URL parameter that holds this table's sort. */
  param?: "orden" | "cuentas";
  /** Text columns start ascending (A→Z); figures start with the highest first. */
  text?: boolean;
  t: T;
  className?: string;
  /** Filter button shown next to the title. */
  filter?: React.ReactNode;
}): React.JSX.Element {
  const current = query[param];
  const desc = `-${field}`;
  const active =
    current === field ? "ascending" : current === desc ? "descending" : "none";
  const natural = text ? field : desc;
  const next = active === "none" ? natural : current === field ? desc : field;
  return (
    <TableHead scope="col" aria-sort={active} className={className}>
      <Link
        href={carteraHref(query, { [param]: next })}
        aria-label={t("sortBy", { column: label })}
        className="text-foreground inline-flex min-h-6 min-w-6 items-center no-underline hover:underline"
      >
        {label}
        {active === "ascending" ? " ↑" : active === "descending" ? " ↓" : ""}
      </Link>
      {filter}
    </TableHead>
  );
}

/** Product types in the order the positions table groups them. */
/** Cash accounts split by whether they pay interest; "saldo" is a plain 0 % balance. */
const CASH_GROUPS = [
  { key: "interest", interest: true, Icon: PiggyBank },
  { key: "balance", interest: false, Icon: Wallet },
] as const;

const KIND_ORDER = ["fund", "etf", "stock", "other"] as const;

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("portfolio");
}

export default async function CarteraPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const query = parseCarteraQuery(await searchParams);
  const hidden = await getPrivacy();
  const [t, ta, tv, locale, api] = [
    await getTranslations("portfolio"),
    await getTranslations("assetClass"),
    await getTranslations("privacy"),
    (await getLocale()) as Locale,
    await getApiClient(),
  ];
  const common = { provider: query.entidad, q: query.q };
  const rangeTexts = (group: "ranges" | "windows") =>
    Object.fromEntries(
      PRICE_RANGES.map((r) => [r, t(`priceChart.${group}.${r}`)]),
    ) as PriceHistoryLabels["ranges"];
  const priceLabels: PriceHistoryLabels = {
    rangeGroup: t("priceChart.rangeGroup"),
    ranges: rangeTexts("ranges"),
    windows: rangeTexts("windows"),
    loading: t("priceChart.loading"),
    unavailable: t("priceChart.unavailable"),
    summary: t.raw("priceChart.summary") as string,
  };
  const result = await attempt(
    Promise.all([
      api.getPositions({
        ...common,
        asset_class: query.clase,
        sort: BACKEND_POSITION_FIELDS.includes(query.orden.replace(/^-/, ""))
          ? query.orden
          : undefined,
      }),
      api.getPositions(common), // without the class, so every tab shows its count
      api.getPositions(), // the whole portfolio, so weights do not change with filters
      api.getAccounts(common),
      api.getConnections(),
      attempt(api.getSummary()), // only for its warnings: may fail alone
    ]),
  );
  if (!result.ok) {
    return (
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
      >
        <h1 className="page-title">{t("title")}</h1>
        <ApiErrorState error={result.error} />
      </main>
    );
  }
  const [fetched, tabCounts, everything, accounts, connections, summary] =
    result.data;
  const weights = computeKindWeights(everything.items);
  // shortcut: the kind, instrument and gain/loss filters are applied to the fetched page (the backend has none of them); upgrade when /positions gets them
  const instrumentKey = (p: Position): string =>
    p.instrument.isin ?? p.instrument.symbol ?? p.instrument.name;
  const keep = (p: Position): boolean =>
    (!query.tipo || p.instrument.kind === query.tipo) &&
    (!query.activo || instrumentKey(p) === query.activo) &&
    (!query.resultado ||
      // sign only, not money maths
      (query.resultado === "ganancia"
        ? Number(p.unrealized_gain.amount.amount) > 0
        : Number(p.unrealized_gain.amount.amount) < 0));
  const kept = fetched.items.filter(keep);
  const positions = {
    ...fetched,
    items: kept,
    total_value: {
      currency: "EUR" as const,
      amount: sumDecimals(kept.map((p) => p.value_eur.amount)),
    },
  };
  /** Total value and unrealised gain (amount and percent of the cost) of some positions. */
  const gainOf = (
    rows: readonly (typeof kept)[number][],
  ): { value: string; gain: Position["unrealized_gain"] } => {
    const value = sumDecimals(rows.map((p) => p.value_eur.amount));
    const amount = sumDecimals(
      rows.map((p) => p.unrealized_gain.amount.amount),
    );
    return {
      value,
      gain: {
        amount: { amount, currency: "EUR" as const },
        // percent of the cost: value minus gain
        percent: ratio(
          amount,
          sumDecimals([
            value,
            amount.startsWith("-") ? amount.slice(1) : `-${amount}`,
          ]),
        ),
      },
    };
  };
  const totalGain = gainOf(kept).gain;
  const filtered = Boolean(
    query.clase ||
    query.tipo ||
    query.entidad ||
    query.q ||
    query.activo ||
    query.resultado,
  );
  const names = new Map(providerNameEntries(connections.items));
  const providerName = (id: string): string => names.get(id) ?? id;
  /** Name, external link, ISIN and SRI of a fund or ETF row. */
  const positionTitle = (p: Position): React.ReactNode => {
    const words = p.instrument.name.split(" ");
    // a one or two letter ending ("clase S") takes the word before it along
    const size = (words.at(-1)?.length ?? 0) < 3 ? 2 : 1;
    const last = words.splice(-size).join(" ");
    return (
      <>
        {words.join(" ")}{" "}
        {/* the link wraps with the last word, so it never sits alone on a line */}
        <span className="whitespace-nowrap">
          {last}
          <PositionLink
            position={p}
            provider={providerName(p.provider_id)}
            t={t}
          />
        </span>
        <span className="text-muted-foreground mt-1 block font-normal">
          <IsinText instrument={p.instrument} t={t} />
          {p.instrument.sri === null
            ? null
            : ` · ${t("sri", { value: p.instrument.sri })}`}
        </span>
      </>
    );
  };
  const instrumentOptions: FilterOption[] = [
    {
      key: "",
      label: t("filters.allInstruments"),
      href: carteraHref(query, { activo: undefined }),
    },
    ...[
      ...new Map(
        everything.items.map((p) => [instrumentKey(p), p.instrument.name]),
      ),
    ]
      .sort((a, b) => a[1].localeCompare(b[1], locale))
      .map(([key, label]) => ({
        key,
        label,
        href: carteraHref(query, { activo: key }),
      })),
  ];
  const providerOptions: FilterOption[] = [
    {
      key: "",
      label: t("filters.allProviders"),
      href: carteraHref(query, { entidad: undefined }),
    },
    ...[...new Set(everything.items.map((p) => p.provider_id))]
      .sort((a, b) => providerName(a).localeCompare(providerName(b), locale))
      .map((id) => ({
        key: id,
        label: providerName(id),
        href: carteraHref(query, { entidad: id }),
      })),
  ];
  const gainOptions: FilterOption[] = [
    {
      key: "",
      label: t("filters.allResults"),
      href: carteraHref(query, { resultado: undefined }),
    },
    {
      key: "ganancia",
      label: t("filters.gains"),
      href: carteraHref(query, { resultado: "ganancia" }),
    },
    {
      key: "perdida",
      label: t("filters.losses"),
      href: carteraHref(query, { resultado: "perdida" }),
    },
  ];
  // shortcut: fields the backend cannot sort are sorted on the fetched page (positions and accounts come in one page); upgrade with server-side pagination
  const positionColumns: Record<string, SortColumn<Position>> = {
    name: { kind: "text", get: (p) => p.instrument.name },
    provider: { kind: "text", get: (p) => providerName(p.provider_id) },
    value: { kind: "number", get: (p) => p.value_eur.amount },
    weight: {
      kind: "number",
      get: (p) => weights.get(positionKey(p)) ?? null,
    },
    gain: { kind: "number", get: (p) => p.unrealized_gain.amount.amount },
    as_of: { kind: "date", get: (p) => p.as_of },
  };
  const cashColumns: Record<string, SortColumn<Account>> = {
    name: { kind: "text", get: (a) => a.name },
    provider: { kind: "text", get: (a) => providerName(a.provider_id) },
    balance: { kind: "number", get: (a) => a.balance_eur.amount },
    rate: { kind: "number", get: (a) => a.interest_rate.effective },
    as_of: { kind: "date", get: (a) => a.as_of },
  };
  const positionRows = sortRows(
    positions.items,
    query.orden,
    positionColumns,
    locale,
  );
  // pages follow the display order (grouped by type), so a page never mixes the groups' order
  const positionPage = paginate(
    KIND_ORDER.flatMap((k) =>
      positionRows.filter((p) => p.instrument.kind === k),
    ),
    query.pagina,
  );
  const rated = mergeRetentions(
    withKnownRates(accounts.items, parseCashRates(process.env.CASH_RATES)),
  );
  // shortcut: accounts are named after their provider, so a provider with two accounts would repeat the name
  const merged = {
    ...rated,
    accounts: rated.accounts.map((a) => ({
      ...a,
      name: t("cashAccount", {
        provider: names.get(a.provider_id) ?? a.provider_id,
      }),
    })),
  };
  const cashRows = query.cuentas
    ? sortRows(merged.accounts, query.cuentas, cashColumns, locale)
    : merged.accounts;
  const cashPage = paginate(
    CASH_GROUPS.flatMap((g) =>
      cashRows.filter(
        (a) => Number(a.interest_rate.effective ?? 0) > 0 === g.interest, // comparison only
      ),
    ),
    query.pc,
  );

  const tabs = [
    {
      key: "all",
      clase: undefined,
      tipo: undefined,
      label: t("tabs.all"),
      count: tabCounts.total,
    },
    ...tabCounts.subtotals
      // a class that holds every position would repeat "All"
      .filter((x) => x.count !== tabCounts.total)
      .map((x) => ({
        key: x.asset_class,
        clase: x.asset_class,
        tipo: undefined,
        label: ta(x.asset_class),
        count: x.count,
      })),
    ...KIND_ORDER.map((k) => ({
      key: k,
      clase: undefined,
      tipo: k,
      label: t(`kind.${k}`),
      count: tabCounts.items.filter((p) => p.instrument.kind === k).length,
    })),
  ];

  const troubled = troubledProviders(
    connections.items,
    summary.ok ? summary.data.warnings : [],
  );
  const noData = (
    rows: readonly { provider_id: string }[],
  ): string | undefined =>
    rows.some((a) => troubled.has(a.provider_id)) ? tv("noData") : undefined;

  return (
    <>
      <Psd2Notice />
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
      >
        <h1 className="page-title">{t("title")}</h1>

        <nav
          aria-label={t("jump.label")}
          className="-mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm"
        >
          {everything.items.length > 0 && (
            <a href="#desglose">{t("jump.breakdown")}</a>
          )}
          <a href="#posiciones">{t("jump.positions")}</a>
          <a href="#efectivo">{t("jump.cash")}</a>
        </nav>

        <form
          method="get"
          action="/cartera"
          className="flex flex-wrap items-end gap-3"
        >
          {query.clase && (
            <input type="hidden" name="clase" value={query.clase} />
          )}
          {query.cuentas && (
            <input type="hidden" name="cuentas" value={query.cuentas} />
          )}
          {query.orden !== "-value" && (
            <input type="hidden" name="orden" value={query.orden} />
          )}
          <label className="flex flex-col gap-1 text-sm">
            {t("filters.provider")}
            <Select
              name="entidad"
              defaultValue={query.entidad ?? ""}
              options={[
                { value: "", label: t("filters.allProviders") },
                ...[...names].map(([id, name]) => ({ value: id, label: name })),
              ]}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("filters.search")}
            <Input
              type="search"
              name="q"
              defaultValue={query.q ?? ""}
              maxLength={100}
              placeholder={t("filters.searchPlaceholder")}
              className="w-64"
            />
          </label>
          <Button type="submit">{t("filters.submit")}</Button>
          {filtered && (
            <ClearFilters href="/cartera">{t("filters.clear")}</ClearFilters>
          )}
        </form>

        <TabBar
          label={t("tabs.label")}
          tabs={tabs.map((tab) => ({
            key: tab.key,
            label: `${tab.label} (${tab.count})`,
            href: carteraHref(query, { clase: tab.clase, tipo: tab.tipo }),
            current: query.clase === tab.clase && query.tipo === tab.tipo,
          }))}
        />

        {everything.items.length > 0 && (
          <Card id="desglose" className="scroll-mt-20">
            <CardHeader>
              <CardTitle className="font-serif text-2xl">
                {t("mixTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <InteractivePie
                locale={locale}
                label={t("mixTitle")}
                labels={{
                  hint: t("mixHint"),
                  items: t("mixItems"),
                  amount: t("mixAmount"),
                  share: t("mixShare"),
                  filter: t("mixFilter"),
                  clear: t("mixClear"),
                }}
                slices={valueByKind(everything.items).map((k) => {
                  const rows = everything.items
                    .filter((p) => p.instrument.kind === k.key)
                    .sort(
                      (x, y) =>
                        Number(y.value_eur.amount) - Number(x.value_eur.amount), // ordering only
                    );
                  const total = sumDecimals(
                    everything.items.map((p) => p.value_eur.amount),
                  );
                  return {
                    key: k.key,
                    label: t(`kind.${k.key}`),
                    weight: k.weight,
                    meta: t("mixCount", { count: rows.length }),
                    // the key comes from instrument.kind, a valid `tipo`
                    href: carteraHref(query, {
                      tipo: k.key as CarteraQuery["tipo"],
                    }),
                    more:
                      rows.length > 5
                        ? t("mixMore", { count: rows.length - 5 })
                        : undefined,
                    value: (
                      <Amount
                        value={{ amount: k.value, currency: "EUR" }}
                        locale={locale}
                        hidden={hidden}
                        hiddenLabel={tv("amountHidden")}
                      />
                    ),
                    items: rows.slice(0, 5).map((p) => ({
                      key: positionKey(p),
                      label: p.instrument.name,
                      weight: ratio(p.value_eur.amount, total),
                      value: (
                        <Amount
                          value={p.value_eur}
                          locale={locale}
                          hidden={hidden}
                          hiddenLabel={tv("amountHidden")}
                        />
                      ),
                    })),
                  };
                })}
              />
            </CardContent>
          </Card>
        )}

        <Card id="posiciones" className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="font-serif text-2xl">
              {t("positions")}
            </CardTitle>
            <dl className="text-muted-foreground flex flex-wrap items-baseline gap-x-8 gap-y-2 text-sm">
              <div className="flex items-baseline gap-2">
                <dt>{t("positionsTotal")}:</dt>
                <dd className="text-foreground text-base font-semibold">
                  <Amount
                    value={positions.total_value}
                    noData={noData(kept)}
                    locale={locale}
                    hidden={hidden}
                    hiddenLabel={tv("amountHidden")}
                  />
                </dd>
              </div>
              <div className="flex items-baseline gap-2">
                <dt>{t("positionsGain")}:</dt>
                <dd className="text-base font-semibold">
                  <Delta
                    noData={noData(kept)}
                    gain={totalGain}
                    locale={locale}
                    hidden={hidden}
                    hiddenLabel={tv("amountHidden")}
                  />
                </dd>
              </div>
              {filtered && (
                <div>
                  {t("positionsShown", {
                    shown: kept.length,
                    total: everything.items.length,
                  })}
                </div>
              )}
            </dl>
          </CardHeader>
          <CardContent className="overflow-x-auto px-3 sm:px-(--card-spacing)">
            <Table className="table-fixed sm:min-w-[48rem]">
              <TableCaption className="sr-only">{t("positions")}</TableCaption>
              <colgroup>
                <col className="w-[53%] sm:w-[40%]" />
                <col className="w-[37%] sm:w-[20%]" />
                <col className="hidden sm:table-column sm:w-[20%]" />
                <col className="w-[10%] sm:w-[20%]" />
              </colgroup>
              <TableHeader className="[&_th]:px-1.5 sm:[&_th]:px-3">
                <TableRow>
                  <SortHead
                    field="name"
                    label={t("cols.instrument")}
                    query={query}
                    t={t}
                    text
                    filter={
                      <>
                        <ColumnFilter
                          label={t("filters.byInstrument")}
                          options={instrumentOptions}
                          selected={query.activo ?? ""}
                          active={Boolean(query.activo)}
                        />
                        <ColumnFilter
                          label={t("filters.byProvider")}
                          options={providerOptions}
                          selected={query.entidad ?? ""}
                          active={Boolean(query.entidad)}
                          icon="provider"
                        />
                      </>
                    }
                  />
                  <SortHead
                    field="value"
                    label={t("cols.value")}
                    query={query}
                    t={t}
                    className="text-right"
                  />
                  <SortHead
                    field="gain"
                    label={t("cols.gain")}
                    query={query}
                    t={t}
                    className="hidden text-right sm:table-cell"
                    filter={
                      <ColumnFilter
                        label={t("filters.byResult")}
                        options={gainOptions}
                        selected={query.resultado ?? ""}
                        active={Boolean(query.resultado)}
                      />
                    }
                  />
                  <TableHead scope="col" className="text-right">
                    <span className="sr-only sm:not-sr-only">
                      {t("cols.details")}
                    </span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:px-1.5 [&_td]:py-3 sm:[&_td]:px-3 sm:[&_td]:py-4 [&_th]:px-1.5 sm:[&_th]:px-3">
                {positions.items.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>{t("empty")}</TableCell>
                  </TableRow>
                )}
                {KIND_ORDER.map((kind) => {
                  const all = positionRows.filter(
                    (p) => p.instrument.kind === kind,
                  );
                  const rows = all.filter((p) => positionPage.rows.includes(p));
                  if (rows.length === 0) return null;
                  return (
                    <Fragment key={kind}>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead
                          scope="colgroup"
                          className="h-14 px-1.5 font-serif text-lg whitespace-normal sm:px-3"
                        >
                          <KindIcon
                            kind={kind}
                            className="text-link -mt-1 mr-3 inline size-5"
                          />
                          {t(`kind.${kind}`)}
                          <span className="text-muted-foreground ml-2 font-sans text-sm font-normal">
                            {all.length}
                          </span>
                        </TableHead>
                        {(() => {
                          const sub = gainOf(all);
                          return (
                            <>
                              <TableCell className="px-1.5 text-right text-sm font-semibold sm:px-3 sm:text-base">
                                <Amount
                                  value={{ amount: sub.value, currency: "EUR" }}
                                  noData={noData(all)}
                                  locale={locale}
                                  hidden={hidden}
                                  hiddenLabel={tv("amountHidden")}
                                />
                                <span className="block font-normal sm:hidden [&_.text-base]:text-xs [&_.text-sm]:text-xs [&_svg]:size-3">
                                  <Delta
                                    noData={noData(all)}
                                    gain={sub.gain}
                                    stacked
                                    locale={locale}
                                    hidden={hidden}
                                    hiddenLabel={tv("amountHidden")}
                                  />
                                </span>
                              </TableCell>
                              <TableCell className="hidden px-1.5 text-right sm:table-cell sm:px-3">
                                <Delta
                                  noData={noData(all)}
                                  gain={sub.gain}
                                  stacked
                                  locale={locale}
                                  hidden={hidden}
                                  hiddenLabel={tv("amountHidden")}
                                />
                              </TableCell>
                              <TableCell />
                            </>
                          );
                        })()}
                      </TableRow>
                      {rows.map((p) => (
                        <ExpandableRow
                          key={positionKey(p)}
                          columns={4}
                          labels={{
                            show: t("showDetails"),
                            hide: t("hideDetails"),
                          }}
                          detail={
                            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,44rem)_minmax(14rem,18rem)] lg:items-center lg:justify-center lg:gap-12">
                              <dl className="grid grid-cols-1 content-start gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:order-2 lg:grid-cols-1 lg:gap-y-0 lg:divide-y">
                                <div className="flex items-baseline justify-between gap-2 lg:py-2.5">
                                  <dt className="text-muted-foreground">
                                    {t("cols.weight")}
                                  </dt>
                                  <dd className="tabular-nums">
                                    {(() => {
                                      const w = weights.get(positionKey(p));
                                      return w ? formatPercent(w, locale) : "—";
                                    })()}
                                  </dd>
                                </div>
                                <div className="flex items-baseline justify-between gap-2 lg:py-2.5">
                                  <dt className="text-muted-foreground">
                                    {t("cols.quantity")}
                                  </dt>
                                  <dd className="tabular-nums">
                                    {hidden ? (
                                      <Masked
                                        filler={maskQuantity()}
                                        label={tv("amountHidden")}
                                      />
                                    ) : (
                                      <span className="privacy-fade">
                                        {formatQuantity(p.quantity, locale)}
                                      </span>
                                    )}
                                  </dd>
                                </div>
                                <div className="flex items-baseline justify-between gap-2 lg:py-2.5">
                                  <dt className="text-muted-foreground">
                                    {t("cols.price")}
                                  </dt>
                                  <dd>
                                    <Amount
                                      value={p.price}
                                      locale={locale}
                                      hidden={hidden}
                                      hiddenLabel={tv("amountHidden")}
                                    />
                                  </dd>
                                </div>
                                <div className="flex items-baseline justify-between gap-2 lg:py-2.5">
                                  <dt className="text-muted-foreground">
                                    {t("cols.asOf")}
                                  </dt>
                                  <dd>
                                    <SourceCell
                                      source={p.source}
                                      asOf={p.as_of}
                                      connections={connections.items}
                                      locale={locale}
                                      t={t}
                                    />
                                  </dd>
                                </div>
                              </dl>
                              {p.instrument.isin && (
                                <PriceHistoryChart
                                  isin={p.instrument.isin}
                                  name={p.instrument.name}
                                  locale={locale}
                                  labels={priceLabels}
                                  hidden={hidden}
                                  hiddenLabel={tv("amountHidden")}
                                />
                              )}
                            </div>
                          }
                          cells={
                            <>
                              <TableHead
                                scope="row"
                                className="max-w-xs font-medium whitespace-normal"
                              >
                                <ProviderLead
                                  providerId={p.provider_id}
                                  name={providerName(p.provider_id)}
                                >
                                  {p.instrument.sri === null &&
                                  p.instrument.kind !== "stock" ? (
                                    <HoverTip
                                      delayed
                                      tip={t("noSri")}
                                      className="block"
                                    >
                                      {positionTitle(p)}
                                    </HoverTip>
                                  ) : (
                                    positionTitle(p)
                                  )}
                                </ProviderLead>
                              </TableHead>
                              {/* the figure the row is about: larger and bolder than the rest */}
                              <TableCell className="text-foreground text-right text-sm font-semibold sm:text-base">
                                <Amount
                                  value={p.value_eur}
                                  noData={noData([p])}
                                  locale={locale}
                                  hidden={hidden}
                                  hiddenLabel={tv("amountHidden")}
                                />
                                <span className="block font-normal sm:hidden [&_.text-base]:text-xs [&_.text-sm]:text-xs [&_svg]:size-3">
                                  <Delta
                                    noData={noData([p])}
                                    gain={p.unrealized_gain}
                                    stacked
                                    locale={locale}
                                    hidden={hidden}
                                    hiddenLabel={tv("amountHidden")}
                                  />
                                </span>
                              </TableCell>
                              <TableCell className="hidden text-right sm:table-cell">
                                <Delta
                                  noData={noData([p])}
                                  gain={p.unrealized_gain}
                                  stacked
                                  locale={locale}
                                  hidden={hidden}
                                  hiddenLabel={tv("amountHidden")}
                                />
                              </TableCell>
                            </>
                          }
                        />
                      ))}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
            <Pagination
              label={t("pagination.positions")}
              pages={positionPage.pages}
              status={t("pagination.status", {
                page: positionPage.page,
                pages: positionPage.pages,
                total: positionRows.length,
              })}
              texts={{
                previous: t("pagination.previous"),
                next: t("pagination.next"),
              }}
              previous={
                positionPage.page > 1
                  ? carteraHref(query, { pagina: positionPage.page - 1 })
                  : undefined
              }
              next={
                positionPage.page < positionPage.pages
                  ? carteraHref(query, { pagina: positionPage.page + 1 })
                  : undefined
              }
            />
          </CardContent>
        </Card>

        <Card id="efectivo" className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="font-serif text-2xl">{t("cash")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <dl className="grid gap-3 sm:grid-cols-3">
              {[
                { key: "total", rows: merged.accounts },
                ...CASH_GROUPS.map((g) => ({
                  key: g.key,
                  rows: merged.accounts.filter(
                    (a) =>
                      Number(a.interest_rate.effective ?? 0) > 0 === g.interest, // comparison only
                  ),
                })),
              ].map((c) => (
                <div
                  key={c.key}
                  className="bg-muted/40 flex flex-col justify-center gap-1 p-4"
                >
                  <dt className="text-muted-foreground text-xs font-medium tracking-wider uppercase">
                    {t(`cashSummary.${c.key}`)}
                  </dt>
                  <dd className="text-2xl font-semibold">
                    <Amount
                      value={{
                        amount: sumDecimals(
                          c.rows.map((a) => a.balance_eur.amount),
                        ),
                        currency: "EUR",
                      }}
                      locale={locale}
                      hidden={hidden}
                      hiddenLabel={tv("amountHidden")}
                      noData={noData(c.rows)}
                    />
                  </dd>
                  {c.key === "interest" && weightedRate(c.rows) !== null && (
                    <p className="text-muted-foreground text-sm">
                      {t("cashSummary.averageRate", {
                        rate: formatPercent(
                          weightedRate(c.rows) ?? "0",
                          locale,
                        ),
                      })}
                    </p>
                  )}
                </div>
              ))}
            </dl>
            <div className="overflow-x-auto">
              <Table className="table-fixed sm:min-w-[48rem]">
                <TableCaption className="sr-only">{t("cash")}</TableCaption>
                <colgroup>
                  <col className="w-[37%] sm:w-[40%]" />
                  <col className="w-[28%] sm:w-[20%]" />
                  <col className="w-[25%] sm:w-[20%]" />
                  <col className="w-[10%] sm:w-[20%]" />
                </colgroup>
                <TableHeader className="[&_th]:px-1.5 sm:[&_th]:px-3">
                  <TableRow>
                    <SortHead
                      field="name"
                      label={t("cols.account")}
                      query={query}
                      t={t}
                      text
                      param="cuentas"
                    />
                    <SortHead
                      field="balance"
                      label={t("cols.balance")}
                      query={query}
                      t={t}
                      param="cuentas"
                      className="text-right"
                    />
                    <SortHead
                      field="rate"
                      label={t("cols.rate")}
                      query={query}
                      t={t}
                      param="cuentas"
                      className="text-right"
                    />
                    <TableHead scope="col" className="text-right">
                      <span className="sr-only sm:not-sr-only">
                        {t("cols.details")}
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="[&_td]:px-1.5 [&_td]:py-3 sm:[&_td]:px-3 sm:[&_td]:py-4 [&_th]:px-1.5 sm:[&_th]:px-3">
                  {accounts.items.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>{t("noCash")}</TableCell>
                    </TableRow>
                  )}
                  {CASH_GROUPS.map((group) => {
                    const all = cashRows.filter(
                      (a) =>
                        Number(a.interest_rate.effective ?? 0) > 0 ===
                        group.interest, // comparison only, not money maths
                    );
                    const rows = all.filter((a) => cashPage.rows.includes(a));
                    if (rows.length === 0) return null;
                    return (
                      <Fragment key={group.key}>
                        <TableRow className="bg-muted/40 hover:bg-muted/40">
                          <TableHead
                            scope="colgroup"
                            className="h-14 px-1.5 font-serif text-base whitespace-normal sm:px-3 sm:text-lg"
                          >
                            <group.Icon
                              aria-hidden
                              strokeWidth={1.5}
                              className="text-link -mt-1 mr-3 hidden size-5 sm:inline"
                            />
                            {t(`cashKind.${group.key}`)}
                            <span className="text-muted-foreground ml-2 font-sans text-sm font-normal">
                              {all.length}
                            </span>
                          </TableHead>
                          <TableCell className="px-1.5 text-right text-sm font-semibold sm:px-3 sm:text-base">
                            <Amount
                              value={{
                                amount: sumDecimals(
                                  all.map((a) => a.balance_eur.amount),
                                ),
                                currency: "EUR",
                              }}
                              locale={locale}
                              hidden={hidden}
                              hiddenLabel={tv("amountHidden")}
                              noData={noData(all)}
                            />
                          </TableCell>
                          <TableCell />
                          <TableCell />
                        </TableRow>
                        {rows.map((a) => (
                          <ExpandableRow
                            key={a.id}
                            columns={4}
                            labels={{
                              show: t("showDetails"),
                              hide: t("hideDetails"),
                            }}
                            detail={
                              <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-1 text-sm">
                                {(ibanOf(a.provider_id) ?? a.iban_masked) && (
                                  <div className="flex items-baseline gap-2">
                                    <dt className="text-muted-foreground">
                                      {t("iban")}
                                    </dt>
                                    <dd className="font-mono">
                                      <AccountIban
                                        providerId={a.provider_id}
                                        masked={
                                          ibanView(
                                            ibanOf(a.provider_id) ??
                                              a.iban_masked ??
                                              "",
                                          ).shown
                                        }
                                        last4={
                                          ibanView(
                                            ibanOf(a.provider_id) ??
                                              a.iban_masked ??
                                              "",
                                          ).copy
                                        }
                                        hidden={hidden}
                                        labels={{
                                          copy: t("copyIban"),
                                          copied: t("ibanCopied"),
                                        }}
                                      />
                                    </dd>
                                  </div>
                                )}
                                <div className="flex items-baseline gap-2">
                                  <dt className="text-muted-foreground">
                                    {t("cols.retention")}
                                  </dt>
                                  <dd>
                                    {(() => {
                                      const r = merged.retention.get(a.id);
                                      return r ? (
                                        <Amount
                                          value={r}
                                          locale={locale}
                                          hidden={hidden}
                                          hiddenLabel={tv("amountHidden")}
                                        />
                                      ) : (
                                        <span className="text-muted-foreground">
                                          —
                                        </span>
                                      );
                                    })()}
                                  </dd>
                                </div>
                                <div className="flex items-baseline gap-2">
                                  <dt className="text-muted-foreground">
                                    {t("cols.asOf")}
                                  </dt>
                                  <dd>
                                    <SourceCell
                                      source={a.source}
                                      asOf={a.as_of}
                                      connections={connections.items}
                                      locale={locale}
                                      t={t}
                                    />
                                  </dd>
                                </div>
                              </dl>
                            }
                            cells={
                              <>
                                <TableHead
                                  scope="row"
                                  className="font-medium whitespace-normal"
                                >
                                  <ProviderLead
                                    providerId={a.provider_id}
                                    name={
                                      names.get(a.provider_id) ?? a.provider_id
                                    }
                                  >
                                    {a.name}
                                    {(ibanOf(a.provider_id) ??
                                      a.iban_masked) && (
                                      <span className="text-muted-foreground block font-mono font-normal">
                                        <CopyIsin
                                          value={
                                            ibanView(
                                              ibanOf(a.provider_id) ??
                                                a.iban_masked ??
                                                "",
                                            ).shown
                                          }
                                          text={
                                            ibanView(
                                              ibanOf(a.provider_id) ??
                                                a.iban_masked ??
                                                "",
                                            ).copy
                                          }
                                          labels={{
                                            copy: t("copyIban"),
                                            copied: t("ibanCopied"),
                                          }}
                                        />
                                      </span>
                                    )}
                                  </ProviderLead>
                                </TableHead>
                                <TableCell className="text-foreground text-right text-sm font-semibold whitespace-normal sm:text-base">
                                  <Amount
                                    value={a.balance}
                                    locale={locale}
                                    hidden={hidden}
                                    hiddenLabel={tv("amountHidden")}
                                    noData={noData([a])}
                                  />
                                  {a.balance.currency !==
                                    a.balance_eur.currency && (
                                    <span className="text-muted-foreground block text-sm font-normal">
                                      <Amount
                                        value={a.balance_eur}
                                        locale={locale}
                                        hidden={hidden}
                                        hiddenLabel={tv("amountHidden")}
                                        noData={noData([a])}
                                      />
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="text-right whitespace-normal tabular-nums">
                                  {a.interest_rate.effective !== null ? (
                                    formatPercent(
                                      a.interest_rate.effective,
                                      locale,
                                    )
                                  ) : (
                                    <span className="max-sm:text-xs">
                                      {t("rateNone")}
                                    </span>
                                  )}
                                  {a.interest_rate.configured !== null &&
                                    a.interest_rate.configured !==
                                      a.interest_rate.effective && (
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
                              </>
                            }
                          />
                        ))}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
              <Pagination
                label={t("pagination.cash")}
                pages={cashPage.pages}
                status={t("pagination.status", {
                  page: cashPage.page,
                  pages: cashPage.pages,
                  total: cashRows.length,
                })}
                texts={{
                  previous: t("pagination.previous"),
                  next: t("pagination.next"),
                }}
                previous={
                  cashPage.page > 1
                    ? carteraHref(query, { pc: cashPage.page - 1 })
                    : undefined
                }
                next={
                  cashPage.page < cashPage.pages
                    ? carteraHref(query, { pc: cashPage.page + 1 })
                    : undefined
                }
              />
            </div>
          </CardContent>
        </Card>
      </main>
    </>
  );
}
