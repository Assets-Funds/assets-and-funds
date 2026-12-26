import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { CopyIsin } from "@/components/finance/copy-isin";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount } from "@/components/finance/amount";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { Delta } from "@/components/finance/delta";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Psd2Notice } from "@/components/layout/psd2-notice";
import { getApiClient } from "@/lib/api/client";
import { providerNameEntries, troubledProviders } from "@/lib/providers";
import { attempt } from "@/lib/api/errors";
import { formatDate, type Locale } from "@/lib/format";
import { getPrivacy } from "@/lib/preferences";
import { GROUP_SIZE, parseBuscarQuery } from "./query";

type T = Awaited<ReturnType<typeof getTranslations>>;

function Group({
  title,
  total,
  href,
  t,
  children,
}: {
  title: string;
  total: number;
  href: string;
  t: T;
  children: React.ReactNode;
}): React.JSX.Element | null {
  if (total === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif text-2xl">
          {title}{" "}
          <span className="text-muted-foreground text-base">({total})</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="flex flex-col gap-2 text-sm">{children}</ul>
        <Link href={href} className="text-sm">
          {t("seeAll", { group: title })}
        </Link>
      </CardContent>
    </Card>
  );
}

const Row = ({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element => (
  <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b pb-2 last:border-0">
    {children}
  </li>
);

const Sub = ({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element => (
  <span className="text-muted-foreground block text-xs">{children}</span>
);

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("search");
}

export default async function BuscarPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const q = parseBuscarQuery(await searchParams);
  const hidden = await getPrivacy();
  const [t, tv, locale, api] = [
    await getTranslations("search"),
    await getTranslations("privacy"),
    (await getLocale()) as Locale,
    await getApiClient(),
  ];
  const title = <h1 className="page-title">{t("title")}</h1>;
  const form = (
    <form
      method="get"
      action="/buscar"
      className="flex flex-wrap items-end gap-3"
    >
      <label className="flex flex-col gap-1 text-sm">
        {t("field")}
        <Input
          type="search"
          name="q"
          defaultValue={q}
          maxLength={100}
          className="w-72"
        />
      </label>
      <Button type="submit">{t("submit")}</Button>
    </form>
  );
  const shell = (body: React.ReactNode): React.JSX.Element => (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6"
    >
      {title}
      {form}
      {body}
    </main>
  );
  if (!q)
    return shell(
      <p className="text-muted-foreground text-sm">{t("prompt")}</p>,
    );

  // No search endpoint exists: the `q` filter of each list is combined here.
  const page = { q, page_size: GROUP_SIZE };
  const result = await attempt(
    Promise.all([
      api.getPositions(page),
      api.getAccounts(page),
      api.getOrders(page),
      api.getMovements(page),
      api.getDocuments(page),
      api.getConnections(),
      attempt(api.getSummary()), // only for its warnings: may fail alone
    ]),
  );
  if (!result.ok) return shell(<ApiErrorState error={result.error} />);
  const [
    positions,
    accounts,
    orders,
    movements,
    documents,
    connections,
    summary,
  ] = result.data;
  const troubled = troubledProviders(
    connections.items,
    summary.ok ? summary.data.warnings : [],
  );
  const names = new Map(providerNameEntries(connections.items));
  const name = (id: string): string => names.get(id) ?? id;
  const enc = encodeURIComponent(q);
  const empty =
    positions.total +
      accounts.total +
      orders.total +
      movements.total +
      documents.total ===
    0;

  const results = shell(
    <>
      <p className="text-muted-foreground text-sm">{t("summary", { q })}</p>
      {empty && (
        <p className="py-4 text-sm" role="status">
          {t("empty", { q })}
        </p>
      )}
      <Group
        title={t("groups.positions")}
        total={positions.total}
        href={`/cartera?q=${enc}`}
        t={t}
      >
        {positions.items.slice(0, GROUP_SIZE).map((p) => (
          <Row
            key={`${p.account_id}-${p.instrument.isin ?? p.instrument.symbol}`}
          >
            <span>
              {p.instrument.name}
              <Sub>
                {p.instrument.isin ? (
                  <CopyIsin
                    value={p.instrument.isin}
                    labels={{ copy: t("copyIsin"), copied: t("isinCopied") }}
                  />
                ) : (
                  (p.instrument.symbol ?? t("noIsin"))
                )}{" "}
                · {name(p.provider_id)}
              </Sub>
            </span>
            <Amount
              value={p.value_eur}
              noData={troubled.has(p.provider_id) ? tv("noData") : undefined}
              locale={locale}
              hidden={hidden}
              hiddenLabel={tv("amountHidden")}
            />
          </Row>
        ))}
      </Group>
      <Group
        title={t("groups.accounts")}
        total={accounts.total}
        href={`/cartera?q=${enc}`}
        t={t}
      >
        {accounts.items.slice(0, GROUP_SIZE).map((a) => (
          <Row key={a.id}>
            <span>
              {a.name}
              <Sub>{name(a.provider_id)}</Sub>
            </span>
            <Amount
              value={a.balance_eur}
              locale={locale}
              hidden={hidden}
              hiddenLabel={tv("amountHidden")}
              noData={troubled.has(a.provider_id) ? tv("noData") : undefined}
            />
          </Row>
        ))}
      </Group>
      <Group
        title={t("groups.orders")}
        total={orders.total}
        href={`/operaciones?vista=ordenes&q=${enc}`}
        t={t}
      >
        {orders.items.slice(0, GROUP_SIZE).map((o) => (
          <Row key={o.id}>
            <span>
              {o.instrument.name}
              <Sub>
                {name(o.provider_id)}
                {o.executed_at
                  ? ` · ${formatDate(o.executed_at.slice(0, 10), locale)}`
                  : ""}
              </Sub>
            </span>
            <Amount
              value={o.net}
              locale={locale}
              hidden={hidden}
              hiddenLabel={tv("amountHidden")}
            />
          </Row>
        ))}
      </Group>
      <Group
        title={t("groups.movements")}
        total={movements.total}
        href={`/operaciones?vista=movimientos&q=${enc}`}
        t={t}
      >
        {movements.items.slice(0, GROUP_SIZE).map((m) => (
          <Row key={m.id}>
            <span>
              {m.concept}
              <Sub>
                {name(m.provider_id)} · {formatDate(m.booking_date, locale)}
              </Sub>
            </span>
            <Delta
              gain={{ amount: m.amount, percent: null }}
              locale={locale}
              hidden={hidden}
              hiddenLabel={tv("amountHidden")}
            />
          </Row>
        ))}
      </Group>
      <Group
        title={t("groups.documents")}
        total={documents.total}
        href="/documentos"
        t={t}
      >
        {documents.items.slice(0, GROUP_SIZE).map((d) => (
          <Row key={d.id}>
            <span>
              {t(`kind.${d.kind}`)}
              <Sub>
                {name(d.provider_id)}
                {d.period ? ` · ${d.period}` : ""}
              </Sub>
            </span>
          </Row>
        ))}
      </Group>
    </>,
  );
  return (
    <>
      <Psd2Notice />
      {results}
    </>
  );
}
