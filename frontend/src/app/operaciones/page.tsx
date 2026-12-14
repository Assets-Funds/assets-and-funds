import { ArrowDownLeft, ArrowUpRight, TriangleAlert } from "lucide-react";
import { CopyIsin } from "@/components/finance/copy-isin";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount, Masked } from "@/components/finance/amount";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { Delta } from "@/components/finance/delta";
import { ExpandableRow } from "@/components/finance/expandable-row";
import { ProviderLead, ProviderMark } from "@/components/finance/provider-mark";
import { Badge } from "@/components/ui/badge";
import { ClearFilters } from "@/components/finance/clear-filters";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { providerNameEntries } from "@/lib/providers";
import { attempt } from "@/lib/api/errors";
import type {
  CashMovement,
  MovementPage,
  Order,
  OrderPage,
  RealizedGain,
  RealizedGainPage,
  TaxWithholding,
  WithholdingPage,
} from "@/lib/api/generated";
import type { ApiClient } from "@/lib/api/client";
import {
  formatDate,
  formatPercent,
  formatQuantity,
  maskQuantity,
  type Locale,
} from "@/lib/format";
import { getPrivacy } from "@/lib/preferences";
import {
  MOVEMENT_SORTS,
  operacionesHref,
  PAGE_SIZE,
  parseOperacionesQuery,
  VISTAS,
  type OperacionesQuery,
} from "./query";

type T = Awaited<ReturnType<typeof getTranslations>>;
type Ctx = {
  t: T;
  locale: Locale;
  hidden: boolean;
  hiddenLabel: string;
  names: ReadonlyMap<string, string>;
};

const NO_VALUE = "—";

/** The page of the open tab, tagged so each table gets its own rows without casts. */
type View =
  | { vista: "ordenes"; page: OrderPage }
  | { vista: "movimientos"; page: MovementPage }
  | { vista: "retenciones"; page: WithholdingPage }
  | { vista: "ganancias"; page: RealizedGainPage };

// only the open tab is fetched; the other three are one click away
async function loadView(
  api: ApiClient,
  query: OperacionesQuery,
): Promise<View> {
  const common = {
    provider: query.entidad,
    from: query.desde,
    to: query.hasta,
    page: query.pagina,
    page_size: PAGE_SIZE,
  };
  switch (query.vista) {
    case "ordenes":
      return {
        vista: "ordenes",
        page: await api.getOrders({
          ...common,
          status: query.estado,
          q: query.q,
        }),
      };
    case "movimientos":
      return {
        vista: "movimientos",
        page: await api.getMovements({
          ...common,
          sort: query.orden,
          q: query.q,
        }),
      };
    case "retenciones":
      return { vista: "retenciones", page: await api.getWithholdings(common) };
    case "ganancias":
      return { vista: "ganancias", page: await api.getRealizedGains(common) };
  }
}

function SortHead({
  field,
  label,
  query,
  t,
  right,
}: {
  field: "booking_date" | "amount";
  label: string;
  query: OperacionesQuery;
  t: T;
  right?: boolean;
}): React.JSX.Element {
  const desc = `-${field}` as (typeof MOVEMENT_SORTS)[number];
  const active =
    query.orden === field
      ? "ascending"
      : query.orden === desc
        ? "descending"
        : undefined;
  const next = active === "descending" ? field : desc;
  return (
    <TableHead
      scope="col"
      aria-sort={active ?? "none"}
      className={right ? "text-right" : undefined}
    >
      <Link
        href={operacionesHref(query, { orden: next })}
        aria-label={t("sortBy", { column: label })}
        className="text-foreground no-underline hover:underline"
      >
        {label}
        {active === "ascending" ? " ↑" : active === "descending" ? " ↓" : ""}
      </Link>
    </TableHead>
  );
}

function MovementsTable({
  items,
  query,
  ctx,
}: {
  items: readonly CashMovement[];
  query: OperacionesQuery;
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <Table>
      <TableCaption className="sr-only">{t("views.movimientos")}</TableCaption>
      <TableHeader>
        <TableRow>
          <SortHead
            field="booking_date"
            label={t("cols.date")}
            query={query}
            t={t}
          />
          <TableHead scope="col">{t("cols.concept")}</TableHead>
          <SortHead
            field="amount"
            label={t("cols.amount")}
            query={query}
            t={t}
            right
          />
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((m) => (
          <TableRow
            key={m.id}
            className={
              m.status === "pending"
                ? "bg-warning-soft/40 border-l-warning border-l-2 border-dashed"
                : undefined
            }
          >
            <TableCell className="whitespace-nowrap">
              {formatDate(m.booking_date, locale)}
            </TableCell>
            <TableCell className="max-w-md whitespace-normal">
              <ProviderLead
                providerId={m.provider_id}
                name={names.get(m.provider_id) ?? m.provider_id}
              >
                {m.status === "pending" && (
                  <Badge className="bg-warning-soft text-warning mr-2">
                    {t("movementStatus.pending")}
                  </Badge>
                )}
                {m.concept}
                {m.counterparty && (
                  <span className="text-muted-foreground block text-xs">
                    {m.counterparty}
                  </span>
                )}
              </ProviderLead>
            </TableCell>
            <TableCell className="text-right">
              <Delta
                gain={{ amount: m.amount, percent: null }}
                locale={locale}
                hidden={hidden}
                hiddenLabel={hiddenLabel}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const ORDER_TONE: Record<Order["status"], string> = {
  completed: "bg-positive-soft text-positive",
  "in-progress": "bg-warning-soft text-warning",
  cancelled: "bg-muted text-muted-foreground",
};

const SIDE_TONE: Record<Order["side"], string> = {
  buy: "text-positive",
  "transfer-in": "text-positive",
  sell: "text-negative",
  "transfer-out": "text-negative",
};

function OrdersTable({
  items,
  ctx,
}: {
  items: readonly Order[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <Table>
      <TableCaption className="sr-only">{t("views.ordenes")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{t("cols.date")}</TableHead>
          <TableHead scope="col">{t("cols.instrument")}</TableHead>
          <TableHead scope="col">{t("cols.type")}</TableHead>
          <TableHead scope="col">{t("cols.status")}</TableHead>
          <TableHead scope="col" className="text-right">
            {t("cols.net")}
          </TableHead>
          <TableHead scope="col">
            <span className="sr-only">{t("cols.details")}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((o) => (
          <ExpandableRow
            key={o.id}
            columns={6}
            className={o.status === "cancelled" ? "opacity-60" : undefined}
            labels={{ show: t("showDetails"), hide: t("hideDetails") }}
            detail={
              <dl className="flex flex-wrap items-baseline gap-x-8 gap-y-1 text-sm">
                <div className="flex items-baseline gap-2">
                  <dt className="text-muted-foreground">
                    {t("cols.quantity")}
                  </dt>
                  <dd className="tabular-nums">
                    {o.status !== "completed" ? (
                      NO_VALUE
                    ) : hidden ? (
                      <Masked filler={maskQuantity()} label={hiddenLabel} />
                    ) : (
                      <span className="privacy-fade">
                        {formatQuantity(o.quantity, locale)}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="text-muted-foreground">{t("cols.price")}</dt>
                  <dd>
                    {o.price ? (
                      <Amount
                        value={o.price}
                        locale={locale}
                        hidden={hidden}
                        hiddenLabel={hiddenLabel}
                      />
                    ) : (
                      NO_VALUE
                    )}
                  </dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="text-muted-foreground">{t("cols.fees")}</dt>
                  <dd>
                    <Amount
                      value={o.fees}
                      locale={locale}
                      hidden={hidden}
                      hiddenLabel={hiddenLabel}
                    />
                  </dd>
                </div>
              </dl>
            }
            cells={
              <>
                <TableCell className="whitespace-nowrap">
                  {o.executed_at
                    ? formatDate(o.executed_at.slice(0, 10), locale)
                    : NO_VALUE}
                </TableCell>
                <TableCell className="max-w-xs whitespace-normal">
                  <ProviderLead
                    providerId={o.provider_id}
                    name={names.get(o.provider_id) ?? o.provider_id}
                  >
                    <span className="font-medium">{o.instrument.name}</span>
                    <span className="text-muted-foreground block text-xs">
                      {o.instrument.isin ? (
                        <CopyIsin
                          value={o.instrument.isin}
                          labels={{
                            copy: t("copyIsin"),
                            copied: t("isinCopied"),
                          }}
                        />
                      ) : (
                        (o.instrument.symbol ?? t("noIsin"))
                      )}
                    </span>
                  </ProviderLead>
                </TableCell>
                <TableCell>
                  {/* icon + word + colour: the side never relies on colour alone */}
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${SIDE_TONE[o.side]}`}
                  >
                    {o.side === "buy" || o.side === "transfer-in" ? (
                      <ArrowDownLeft aria-hidden className="size-4" />
                    ) : (
                      <ArrowUpRight aria-hidden className="size-4" />
                    )}
                    {t(`side.${o.side}`)}
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    {t(`orderKind.${o.kind}`)}
                  </span>
                </TableCell>
                <TableCell>
                  {/* done is the normal case: only what needs attention gets a badge */}
                  {o.status === "completed" ? (
                    <span className="text-muted-foreground text-xs">
                      {t(`orderStatus.${o.status}`)}
                    </span>
                  ) : (
                    <Badge className={ORDER_TONE[o.status]}>
                      {t(`orderStatus.${o.status}`)}
                    </Badge>
                  )}
                </TableCell>
                {/* the figure the row is about: larger and bolder than the rest */}
                <TableCell
                  className={`text-right font-semibold ${o.status === "cancelled" ? "line-through" : ""}`}
                >
                  <Amount
                    value={o.net}
                    locale={locale}
                    hidden={hidden}
                    hiddenLabel={hiddenLabel}
                  />
                </TableCell>
              </>
            }
          />
        ))}
      </TableBody>
    </Table>
  );
}

function WithholdingsTable({
  items,
  ctx,
}: {
  items: readonly TaxWithholding[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <Table>
      <TableCaption className="sr-only">{t("views.retenciones")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{t("cols.date")}</TableHead>
          <TableHead scope="col">{t("cols.provider")}</TableHead>
          <TableHead scope="col">{t("cols.type")}</TableHead>
          <TableHead scope="col">{t("cols.country")}</TableHead>
          <TableHead scope="col" className="text-right">
            {t("cols.rate")}
          </TableHead>
          <TableHead scope="col" className="text-right">
            {t("cols.gross")}
          </TableHead>
          <TableHead scope="col" className="text-right">
            {t("cols.withheld")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((w) => (
          <TableRow key={w.id}>
            <TableCell className="whitespace-nowrap">
              {formatDate(w.date, locale)}
            </TableCell>
            <TableCell>
              <ProviderMark
                providerId={w.provider_id}
                name={names.get(w.provider_id) ?? w.provider_id}
              />
            </TableCell>
            <TableCell>{t(`withholdingKind.${w.kind}`)}</TableCell>
            <TableCell>{w.country ?? NO_VALUE}</TableCell>
            <TableCell className="text-right tabular-nums">
              {w.rate ? formatPercent(w.rate, locale) : NO_VALUE}
            </TableCell>
            <TableCell className="text-right">
              <Amount
                value={w.gross}
                locale={locale}
                hidden={hidden}
                hiddenLabel={hiddenLabel}
              />
            </TableCell>
            <TableCell className="text-right">
              <Amount
                value={w.withheld}
                locale={locale}
                hidden={hidden}
                hiddenLabel={hiddenLabel}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function GainsTable({
  items,
  ctx,
}: {
  items: readonly RealizedGain[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <Table>
      <TableCaption className="sr-only">{t("views.ganancias")}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{t("cols.date")}</TableHead>
          <TableHead scope="col">{t("cols.instrument")}</TableHead>
          <TableHead scope="col">{t("cols.method")}</TableHead>
          <TableHead scope="col" className="text-right">
            {t("cols.gain")}
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((g) => (
          <TableRow key={g.id}>
            <TableCell className="whitespace-nowrap">
              {formatDate(g.date, locale)}
            </TableCell>
            <TableCell className="max-w-xs whitespace-normal">
              <ProviderLead
                providerId={g.provider_id}
                name={names.get(g.provider_id) ?? g.provider_id}
              >
                {g.instrument.name}
              </ProviderLead>
            </TableCell>
            <TableCell>{t(`gainMethod.${g.method}`)}</TableCell>
            <TableCell className="text-right">
              <Delta
                gain={{ amount: g.gain, percent: null }}
                locale={locale}
                hidden={hidden}
                hiddenLabel={hiddenLabel}
              />
              {g.incomplete && (
                <Badge className="bg-warning-soft text-warning ml-2">
                  {t("incomplete")}
                </Badge>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Note({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p
      role="note"
      className="bg-warning-soft text-warning flex items-start gap-2 p-2 text-sm"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function Pagination({
  query,
  total,
  t,
}: {
  query: OperacionesQuery;
  total: number;
  t: T;
}): React.JSX.Element | null {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages === 1) return null;
  const link = (page: number, label: string, enabled: boolean) =>
    enabled ? (
      <Link href={operacionesHref(query, { pagina: page })} rel="nofollow">
        {label}
      </Link>
    ) : (
      <span aria-disabled="true" className="text-muted-foreground">
        {label}
      </span>
    );
  return (
    <nav
      aria-label={t("pagination.label")}
      className="flex items-center justify-between gap-4 pt-4 text-sm"
    >
      {link(
        Math.min(query.pagina - 1, pages), // from a page past the end, back to the last one
        t("pagination.previous"),
        query.pagina > 1,
      )}
      <span>
        {t("pagination.status", { page: query.pagina, pages, total })}
      </span>
      {link(query.pagina + 1, t("pagination.next"), query.pagina < pages)}
    </nav>
  );
}

function YearTotals({
  rows,
  t,
}: {
  rows: readonly { year: number; label: React.ReactNode }[];
  t: T;
}): React.JSX.Element | null {
  if (rows.length === 0) return null;
  return (
    <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
      <dt className="sr-only">{t("yearTotals")}</dt>
      {rows.map((r) => (
        <div key={r.year} className="contents">
          <dt className="font-medium">{r.year}</dt>
          <dd>{r.label}</dd>
        </div>
      ))}
    </dl>
  );
}

export default async function OperacionesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const query = parseOperacionesQuery(await searchParams);
  const hidden = await getPrivacy();
  const [t, tv, locale, api] = [
    await getTranslations("operations"),
    await getTranslations("privacy"),
    (await getLocale()) as Locale,
    await getApiClient(),
  ];
  const data = Promise.all([loadView(api, query), api.getConnections()]);
  const result = await attempt(data);
  const header = <h1 className="font-serif text-4xl">{t("title")}</h1>;
  if (!result.ok) {
    return (
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
      >
        {header}
        <ApiErrorState error={result.error} />
      </main>
    );
  }
  const [view, connections] = result.data;
  const { page } = view;
  const names = new Map(providerNameEntries(connections.items));
  const ctx: Ctx = {
    t,
    locale,
    hidden,
    hiddenLabel: tv("amountHidden"),
    names,
  };
  const filtered = Boolean(
    query.entidad || query.desde || query.hasta || query.estado || query.q,
  );
  const hasQ = query.vista === "ordenes" || query.vista === "movimientos";
  const hasPending =
    view.vista === "movimientos" &&
    view.page.items.some((m) => m.status === "pending");
  const hasInProgress =
    view.vista === "ordenes" &&
    view.page.items.some((o) => o.status === "in-progress");
  const hasIncomplete =
    view.vista === "ganancias" && view.page.items.some((g) => g.incomplete);

  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
    >
      {header}

      <nav
        aria-label={t("tabs.label")}
        className="flex flex-wrap gap-1 border-b"
      >
        {VISTAS.map((v) => (
          <Link
            key={v}
            href={operacionesHref(
              {
                ...query,
                estado: undefined,
                q: undefined,
                orden: MOVEMENT_SORTS[0],
              },
              { vista: v },
            )}
            aria-current={query.vista === v ? "page" : undefined}
            className="text-foreground hover:bg-muted aria-[current=page]:border-primary -mb-px border-b-2 border-transparent px-3 py-2 text-sm no-underline aria-[current=page]:font-medium"
          >
            {t(`views.${v}`)}
          </Link>
        ))}
      </nav>

      <form
        method="get"
        action="/operaciones"
        className="flex flex-wrap items-end gap-3"
      >
        {query.vista !== VISTAS[0] && (
          <input type="hidden" name="vista" value={query.vista} />
        )}
        {query.vista === "movimientos" && query.orden !== MOVEMENT_SORTS[0] && (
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
          {t("filters.from")}
          <Input type="date" name="desde" defaultValue={query.desde ?? ""} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("filters.to")}
          <Input type="date" name="hasta" defaultValue={query.hasta ?? ""} />
        </label>
        {query.vista === "ordenes" && (
          <label className="flex flex-col gap-1 text-sm">
            {t("filters.status")}
            <Select
              name="estado"
              defaultValue={query.estado ?? ""}
              options={[
                { value: "", label: t("filters.allStatuses") },
                ...(["completed", "in-progress", "cancelled"] as const).map(
                  (s) => ({ value: s, label: t(`orderStatus.${s}`) }),
                ),
              ]}
            />
          </label>
        )}
        {hasQ && (
          <label className="flex flex-col gap-1 text-sm">
            {t(`filters.search.${query.vista}`)}
            <Input
              type="search"
              name="q"
              defaultValue={query.q ?? ""}
              maxLength={100}
              placeholder={t(`filters.placeholder.${query.vista}`)}
              className="w-64"
            />
          </label>
        )}
        <Button type="submit">{t("filters.submit")}</Button>
        {filtered && (
          <ClearFilters
            href={operacionesHref({
              ...query,
              entidad: undefined,
              desde: undefined,
              hasta: undefined,
              estado: undefined,
              q: undefined,
            })}
          >
            {t("filters.clear")}
          </ClearFilters>
        )}
      </form>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-2xl">
            {t(`views.${query.vista}`)}
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            {t("count", { count: page.total })}
          </p>
          {hasPending && <Note>{t("pendingNote")}</Note>}
          {hasInProgress && <Note>{t("inProgressNote")}</Note>}
          {hasIncomplete && <Note>{t("incompleteNote")}</Note>}
          {view.vista === "retenciones" && view.page.items.length > 0 && (
            <YearTotals
              t={t}
              rows={view.page.totals_by_year.map((y) => ({
                year: y.year,
                label: (
                  <>
                    {t("cols.gross")}:{" "}
                    <Amount
                      value={y.gross}
                      locale={locale}
                      hidden={hidden}
                      hiddenLabel={tv("amountHidden")}
                    />
                    {" · "}
                    {t("cols.withheld")}:{" "}
                    <Amount
                      value={y.withheld}
                      locale={locale}
                      hidden={hidden}
                      hiddenLabel={tv("amountHidden")}
                    />
                  </>
                ),
              }))}
            />
          )}
          {view.vista === "ganancias" && view.page.items.length > 0 && (
            <YearTotals
              t={t}
              rows={view.page.totals_by_year.map((y) => ({
                year: y.year,
                label: (
                  <>
                    <Delta
                      gain={{ amount: y.gain, percent: null }}
                      locale={locale}
                      hidden={hidden}
                      hiddenLabel={tv("amountHidden")}
                    />
                    {y.incomplete && (
                      <Badge className="bg-warning-soft text-warning ml-2">
                        {t("incomplete")}
                      </Badge>
                    )}
                  </>
                ),
              }))}
            />
          )}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {page.items.length === 0 ? (
            <p className="text-muted-foreground py-6 text-sm">
              {filtered || page.total > 0 ? (
                <>
                  {t("emptyFiltered")}{" "}
                  <Link href={operacionesHref(query, { pagina: 1 })}>
                    {t("backToStart")}
                  </Link>
                </>
              ) : (
                t(`empty.${query.vista}`)
              )}
            </p>
          ) : view.vista === "movimientos" ? (
            <MovementsTable items={view.page.items} query={query} ctx={ctx} />
          ) : view.vista === "ordenes" ? (
            <OrdersTable items={view.page.items} ctx={ctx} />
          ) : view.vista === "retenciones" ? (
            <WithholdingsTable items={view.page.items} ctx={ctx} />
          ) : (
            <GainsTable items={view.page.items} ctx={ctx} />
          )}
          <Pagination query={query} total={page.total} t={t} />
        </CardContent>
      </Card>
    </main>
  );
}
