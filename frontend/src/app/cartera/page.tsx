import { AlertTriangle } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount } from "@/components/finance/amount";
import { Delta } from "@/components/finance/delta";
import { Badge } from "@/components/ui/badge";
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
import { getApiClient } from "@/lib/api/client";
import {
  formatDateTime,
  formatQuantity,
  formatPercent,
  type Locale,
} from "@/lib/format";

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

export default async function CarteraPage(): Promise<React.JSX.Element> {
  const [t, locale, api] = [
    await getTranslations("portfolio"),
    (await getLocale()) as Locale,
    getApiClient(),
  ];
  const [positions, accounts, connections] = await Promise.all([
    api.getPositions(),
    api.getAccounts(),
    api.getConnections(),
  ]);
  const names = new Map(
    connections.items.map((c) => [c.provider_id, c.provider_name]),
  );

  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col gap-8 p-6"
    >
      <h1 className="font-serif text-4xl">{t("title")}</h1>

      <Card>
        <CardHeader>
          <CardTitle className="font-serif text-2xl">
            {t("positions")}
          </CardTitle>
          <p className="text-muted-foreground text-sm">
            {t("positionsTotal")}:{" "}
            <Amount value={positions.total_value} locale={locale} />
          </p>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableCaption className="sr-only">{t("positions")}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("cols.instrument")}</TableHead>
                <TableHead scope="col">{t("cols.provider")}</TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.quantity")}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.price")}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.value")}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.weight")}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {t("cols.gain")}
                </TableHead>
                <TableHead scope="col">{t("cols.asOf")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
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
                    {formatQuantity(p.quantity, locale)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount value={p.price} locale={locale} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount value={p.value_eur} locale={locale} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatPercent(p.weight, locale)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Delta gain={p.unrealized_gain} locale={locale} />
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
                    <Amount value={a.balance} locale={locale} />
                    {a.balance.currency !== a.balance_eur.currency && (
                      <span className="text-muted-foreground block">
                        <Amount value={a.balance_eur} locale={locale} />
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
