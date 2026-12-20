import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  TriangleAlert,
} from "lucide-react";
import { CopyIsin } from "@/components/finance/copy-isin";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount, Masked } from "@/components/finance/amount";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { Delta } from "@/components/finance/delta";
import { Pagination } from "@/components/finance/pagination";
import { ExpandableRow } from "@/components/finance/expandable-row";
import { ProviderLead, ProviderMark } from "@/components/finance/provider-mark";
import { Badge } from "@/components/ui/badge";
import { ClearFilters } from "@/components/finance/clear-filters";
import { FiltersToggle } from "@/components/finance/filters-toggle";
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

/** Provider display name, falling back to its id. */
const providerName = (names: Ctx["names"], id: string): string =>
  names.get(id) ?? id;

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

type MovementSort = (typeof MOVEMENT_SORTS)[number];
type SortField = "booking_date" | "amount";

/** The sort state of one column and the sort a click on it leads to. */
function sortState(
  query: OperacionesQuery,
  field: SortField,
): { active: "ascending" | "descending" | undefined; next: MovementSort } {
  const desc = `-${field}` as MovementSort;
  const active =
    query.orden === field
      ? "ascending"
      : query.orden === desc
        ? "descending"
        : undefined;
  return { active, next: active === "descending" ? field : desc };
}

const sortArrow = (active: "ascending" | "descending" | undefined): string =>
  active === "ascending" ? " ↑" : active === "descending" ? " ↓" : "";

function SortHead({
  field,
  label,
  query,
  t,
  right,
}: {
  field: SortField;
  label: string;
  query: OperacionesQuery;
  t: T;
  right?: boolean;
}): React.JSX.Element {
  const { active, next } = sortState(query, field);
  return (
    <TableHead
      scope="col"
      aria-sort={active ?? "none"}
      className={right ? "text-right" : undefined}
    >
      <Link
        href={operacionesHref(query, { orden: next })}
        aria-label={t("sortBy", { column: label })}
        className="text-foreground inline-flex min-h-6 min-w-6 items-center no-underline hover:underline"
      >
        {label}
        {sortArrow(active)}
      </Link>
    </TableHead>
  );
}

/** The sort links of the movements table, for the cards below `sm` where it has no header. */
function SortLinks({
  query,
  t,
}: {
  query: OperacionesQuery;
  t: T;
}): React.JSX.Element {
  const fields: [SortField, string][] = [
    ["booking_date", t("cols.date")],
    ["amount", t("cols.amount")],
  ];
  return (
    <div className="flex items-center gap-4 pb-2 text-sm sm:hidden">
      {fields.map(([field, label]) => {
        const { active, next } = sortState(query, field);
        return (
          <Link
            key={field}
            href={operacionesHref(query, { orden: next })}
            aria-label={t("sortBy", { column: label })}
            className="text-foreground inline-flex min-h-6 min-w-6 items-center no-underline hover:underline"
          >
            {label}
            {sortArrow(active)}
          </Link>
        );
      })}
    </div>
  );
}

/** Movements as cards below `sm`: date and concept, then the amount. */
function MovementsCards({
  items,
  ctx,
}: {
  items: readonly CashMovement[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <ul className="flex flex-col divide-y sm:hidden">
      {items.map((m) => (
        <li
          key={m.id}
          className={`py-3 ${m.status === "pending" ? "bg-warning-soft/40 border-l-warning border-l-2 border-dashed pl-2" : ""}`}
        >
          <div className="flex items-start gap-3">
            <span className="text-muted-foreground text-xs whitespace-nowrap">
              {formatDate(m.booking_date, locale)}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <ProviderLead
                providerId={m.provider_id}
                name={providerName(names, m.provider_id)}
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
            </div>
          </div>
          <div className="mt-2 text-right text-base font-bold">
            <Delta
              gain={{ amount: m.amount, percent: null }}
              locale={locale}
              hidden={hidden}
              hiddenLabel={hiddenLabel}
            />
          </div>
        </li>
      ))}
    </ul>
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
    <Table className="max-sm:hidden">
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
                name={providerName(names, m.provider_id)}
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
            <TableCell className="text-right text-base font-bold">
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
  cancelled: "bg-negative-soft text-negative",
};

/** Money coming in or going out of the position, as colour and arrow (never colour alone). */
const SIDE = {
  buy: { tone: "text-positive", Icon: ArrowDownLeft },
  "transfer-in": { tone: "text-positive", Icon: ArrowDownLeft },
  sell: { tone: "text-negative", Icon: ArrowUpRight },
  "transfer-out": { tone: "text-negative", Icon: ArrowUpRight },
} as const satisfies Record<Order["side"], unknown>;

function Stat({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function OrderSide({ order: o, t }: { order: Order; t: T }): React.JSX.Element {
  const { Icon } = SIDE[o.side];
  return (
    <>
      <span
        className={`inline-flex items-center gap-1 font-semibold ${SIDE[o.side].tone}`}
      >
        <Icon aria-hidden className="size-4" />
        {t(`side.${o.side}`)}
      </span>
      <span className="text-muted-foreground block text-xs">
        {t(`orderKind.${o.kind}`)}
      </span>
    </>
  );
}

/** Status badge: green when done, amber in progress, red cancelled (never colour alone: it has text). */
function OrderStatus({
  order: o,
  t,
}: {
  order: Order;
  t: T;
}): React.JSX.Element {
  return (
    <Badge className={ORDER_TONE[o.status]}>
      {t(`orderStatus.${o.status}`)}
    </Badge>
  );
}

function OrderInstrument({
  order: o,
  ctx,
}: {
  order: Order;
  ctx: Ctx;
}): React.JSX.Element {
  const { t, names } = ctx;
  return (
    <ProviderLead
      providerId={o.provider_id}
      name={providerName(names, o.provider_id)}
    >
      <span className="font-medium">{o.instrument.name}</span>
      <span className="text-muted-foreground block text-xs">
        {o.instrument.isin ? (
          <CopyIsin
            value={o.instrument.isin}
            labels={{ copy: t("copyIsin"), copied: t("isinCopied") }}
          />
        ) : (
          (o.instrument.symbol ?? t("noIsin"))
        )}
      </span>
    </ProviderLead>
  );
}

/** Quantity, price and fees of an order. */
function OrderDetail({
  order: o,
  ctx,
}: {
  order: Order;
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel } = ctx;
  return (
    <dl className="grid max-w-md grid-cols-3 gap-4 text-sm">
      <Stat label={t("cols.quantity")}>
        {o.status !== "completed" ? (
          NO_VALUE
        ) : hidden ? (
          <Masked filler={maskQuantity()} label={hiddenLabel} />
        ) : (
          <span className="privacy-fade">
            {formatQuantity(o.quantity, locale)}
          </span>
        )}
      </Stat>
      <Stat label={t("cols.price")}>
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
      </Stat>
      <Stat label={t("cols.fees")}>
        <Amount
          value={o.fees}
          locale={locale}
          hidden={hidden}
          hiddenLabel={hiddenLabel}
        />
      </Stat>
    </dl>
  );
}

/** Orders as cards below `sm`, where the table would be cut: the key facts, then a toggle. */
function OrdersCards({
  items,
  ctx,
}: {
  items: readonly Order[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel } = ctx;
  return (
    <ul className="flex flex-col divide-y sm:hidden">
      {items.map((o) => (
        <li
          key={o.id}
          className={`py-3 ${o.status === "cancelled" ? "opacity-60" : ""}`}
        >
          <div className="flex items-start gap-3">
            <span className="text-muted-foreground text-xs whitespace-nowrap">
              {o.executed_at
                ? formatDate(o.executed_at.slice(0, 10), locale)
                : NO_VALUE}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <OrderInstrument order={o} ctx={ctx} />
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-sm">
            <span>
              <OrderSide order={o} t={t} />
            </span>
            <OrderStatus order={o} t={t} />
            <span
              className={`text-base font-bold ${o.status === "cancelled" ? "line-through" : ""}`}
            >
              <Amount
                value={o.net}
                locale={locale}
                hidden={hidden}
                hiddenLabel={hiddenLabel}
              />
            </span>
          </div>
          <details className="group">
            <summary className="text-muted-foreground hover:text-foreground mt-2 flex cursor-pointer list-none items-center gap-1 text-xs [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden
                className="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              />
              <span className="group-open:hidden">{t("showDetails")}</span>
              <span className="hidden group-open:inline">
                {t("hideDetails")}
              </span>
            </summary>
            <div className="bg-muted/30 mt-2 p-3">
              <OrderDetail order={o} ctx={ctx} />
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

function OrdersTable({
  items,
  ctx,
}: {
  items: readonly Order[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel } = ctx;
  return (
    <Table className="max-sm:hidden">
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
            detail={<OrderDetail order={o} ctx={ctx} />}
            cells={
              <>
                <TableCell className="whitespace-nowrap">
                  {o.executed_at
                    ? formatDate(o.executed_at.slice(0, 10), locale)
                    : NO_VALUE}
                </TableCell>
                <TableCell className="w-full whitespace-normal">
                  <OrderInstrument order={o} ctx={ctx} />
                </TableCell>
                <TableCell>
                  <OrderSide order={o} t={t} />
                </TableCell>
                <TableCell>
                  <OrderStatus order={o} t={t} />
                </TableCell>
                {/* the figure the row is about: larger and bolder than the rest */}
                <TableCell
                  className={`text-right text-base font-bold ${o.status === "cancelled" ? "line-through" : ""}`}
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

/** Withholdings as cards below `sm`: provider, type and amount withheld, then rate and gross. */
function WithholdingsCards({
  items,
  ctx,
}: {
  items: readonly TaxWithholding[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <ul className="flex flex-col divide-y sm:hidden">
      {items.map((w) => (
        <li key={w.id} className="py-3">
          <div className="flex items-start gap-3">
            <span className="text-muted-foreground text-xs whitespace-nowrap">
              {formatDate(w.date, locale)}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <ProviderMark
                providerId={w.provider_id}
                name={providerName(names, w.provider_id)}
              />
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-sm">
            <span>
              {t(`withholdingKind.${w.kind}`)}
              {w.country && (
                <span className="text-muted-foreground"> · {w.country}</span>
              )}
            </span>
            <span className="text-base font-bold">
              <Amount
                value={w.withheld}
                locale={locale}
                hidden={hidden}
                hiddenLabel={hiddenLabel}
              />
            </span>
          </div>
          <details className="group">
            <summary className="text-muted-foreground hover:text-foreground mt-2 flex cursor-pointer list-none items-center gap-1 text-xs [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden
                className="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              />
              <span className="group-open:hidden">{t("showDetails")}</span>
              <span className="hidden group-open:inline">
                {t("hideDetails")}
              </span>
            </summary>
            <dl className="bg-muted/30 mt-2 grid max-w-md grid-cols-2 gap-4 p-3 text-sm">
              <Stat label={t("cols.rate")}>
                {w.rate ? formatPercent(w.rate, locale) : NO_VALUE}
              </Stat>
              <Stat label={t("cols.gross")}>
                <Amount
                  value={w.gross}
                  locale={locale}
                  hidden={hidden}
                  hiddenLabel={hiddenLabel}
                />
              </Stat>
            </dl>
          </details>
        </li>
      ))}
    </ul>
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
    <Table className="max-sm:hidden">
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
                name={providerName(names, w.provider_id)}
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
            <TableCell className="text-right text-base font-bold">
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

/** Realized gains as cards below `sm`: date and instrument, then method and gain. */
function GainsCards({
  items,
  ctx,
}: {
  items: readonly RealizedGain[];
  ctx: Ctx;
}): React.JSX.Element {
  const { t, locale, hidden, hiddenLabel, names } = ctx;
  return (
    <ul className="flex flex-col divide-y sm:hidden">
      {items.map((g) => (
        <li key={g.id} className="py-3">
          <div className="flex items-start gap-3">
            <span className="text-muted-foreground text-xs whitespace-nowrap">
              {formatDate(g.date, locale)}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <ProviderLead
                providerId={g.provider_id}
                name={providerName(names, g.provider_id)}
              >
                {g.instrument.name}
              </ProviderLead>
            </div>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">
              {t(`gainMethod.${g.method}`)}
            </span>
            <span className="text-base font-bold">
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
            </span>
          </div>
        </li>
      ))}
    </ul>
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
    <Table className="max-sm:hidden">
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
                name={providerName(names, g.provider_id)}
              >
                {g.instrument.name}
              </ProviderLead>
            </TableCell>
            <TableCell>{t(`gainMethod.${g.method}`)}</TableCell>
            <TableCell className="text-right text-base font-bold">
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

function OperationsPagination({
  query,
  total,
  t,
}: {
  query: OperacionesQuery;
  total: number;
  t: T;
}): React.JSX.Element {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  return (
    <Pagination
      pages={pages}
      label={t("pagination.label")}
      status={t("pagination.status", { page: query.pagina, pages, total })}
      // from a page past the end, back to the last one
      previous={
        query.pagina > 1
          ? operacionesHref(query, {
              pagina: Math.min(query.pagina - 1, pages),
            })
          : undefined
      }
      next={
        query.pagina < pages
          ? operacionesHref(query, { pagina: query.pagina + 1 })
          : undefined
      }
      texts={{ previous: t("pagination.previous"), next: t("pagination.next") }}
    />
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

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("operations");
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
  const activeFilters = [
    query.entidad,
    query.desde,
    query.hasta,
    query.estado,
    query.q,
  ].filter(Boolean).length;
  const filtered = activeFilters > 0;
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

      <FiltersToggle
        label={t("filters.toggle")}
        active={
          filtered ? t("filters.active", { count: activeFilters }) : undefined
        }
      >
        <form
          method="get"
          action="/operaciones"
          className="grid items-end gap-3 sm:max-w-3xl sm:grid-cols-3"
        >
          {query.vista !== VISTAS[0] && (
            <input type="hidden" name="vista" value={query.vista} />
          )}
          {query.vista === "movimientos" &&
            query.orden !== MOVEMENT_SORTS[0] && (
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
          {/* the search shares its cell with the buttons and fills the row, so both rows end at
            the same edge */}
          <div
            className={`flex items-end gap-3 ${query.vista === "ordenes" ? "sm:col-span-2" : "sm:col-span-3"}`}
          >
            {hasQ && (
              <label className="flex flex-1 flex-col gap-1 text-sm">
                {t(`filters.search.${query.vista}`)}
                <Input
                  type="search"
                  name="q"
                  defaultValue={query.q ?? ""}
                  maxLength={100}
                  placeholder={t(`filters.placeholder.${query.vista}`)}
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
          </div>
        </form>
      </FiltersToggle>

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
            <>
              <SortLinks query={query} t={t} />
              <MovementsCards items={view.page.items} ctx={ctx} />
              <MovementsTable items={view.page.items} query={query} ctx={ctx} />
            </>
          ) : view.vista === "ordenes" ? (
            <>
              <OrdersCards items={view.page.items} ctx={ctx} />
              <OrdersTable items={view.page.items} ctx={ctx} />
            </>
          ) : view.vista === "retenciones" ? (
            <>
              <WithholdingsCards items={view.page.items} ctx={ctx} />
              <WithholdingsTable items={view.page.items} ctx={ctx} />
            </>
          ) : (
            <>
              <GainsCards items={view.page.items} ctx={ctx} />
              <GainsTable items={view.page.items} ctx={ctx} />
            </>
          )}
          <OperationsPagination query={query} total={page.total} t={t} />
        </CardContent>
      </Card>
    </main>
  );
}
