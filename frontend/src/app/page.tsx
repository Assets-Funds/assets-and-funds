import { getLocale, getTranslations } from "next-intl/server";
import { NestedPieChart, PieChart } from "@/components/finance/pie-chart";
import { Amount } from "@/components/finance/amount";
import { Delta } from "@/components/finance/delta";
import { ProviderMark } from "@/components/finance/provider-mark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import type { Connection } from "@/lib/api/generated";
import { formatDateTime, formatPercent, type Locale } from "@/lib/format";
import { allocationWithCashAsFixedIncome, mixByKind } from "@/lib/mix";
import { getPrivacy } from "@/lib/preferences";
import { providerNameEntries } from "@/lib/providers";

const STATUS_TONE: Record<Connection["status"], string> = {
  ok: "bg-positive-soft text-positive",
  "needs-reauth": "bg-warning-soft text-warning",
  degraded: "bg-warning-soft text-warning",
  error: "bg-negative-soft text-negative",
};
const SEVERITY: Connection["status"][] = [
  "ok",
  "degraded",
  "needs-reauth",
  "error",
];

/** Resumen: key figures, asset classes and providers with their connection state. */
export default async function OverviewPage(): Promise<React.JSX.Element> {
  const [t, tp, ta, locale, hidden, api] = [
    await getTranslations("overview"),
    await getTranslations("portfolio"),
    await getTranslations("assetClass"),
    (await getLocale()) as Locale,
    await getPrivacy(),
    await getApiClient(),
  ];
  const result = await attempt(
    Promise.all([api.getSummary(), api.getConnections()]),
  );
  if (!result.ok) {
    return (
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6"
      >
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <ApiErrorState error={result.error} />
      </main>
    );
  }
  const [summary, connections] = result.data;
  // the mix is optional: if positions fail, the rest of the summary still shows
  const positions = await attempt(api.getPositions());
  const mix = positions.ok
    ? mixByKind(positions.data.items, summary.cash_total.amount)
    : [];
  const names = new Map(providerNameEntries(connections.items));
  const name = (id: string): string => names.get(id) ?? id;
  const warned = new Map(summary.warnings.map((w) => [w.provider_id, w]));
  // worst status among a provider's connections
  const statusOf = (id: string): Connection["status"] =>
    connections.items
      .filter((c) => c.provider_id === id)
      .map((c) => c.status)
      .reduce(
        (a, b) => (SEVERITY.indexOf(b) > SEVERITY.indexOf(a) ? b : a),
        "ok" as Connection["status"],
      );

  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6"
    >
      <div>
        <h1 className="font-serif text-4xl">{t("title")}</h1>
        <p className="text-muted-foreground text-sm">
          {t("asOf", { date: formatDateTime(summary.as_of, locale) })}
        </p>
      </div>

      {summary.warnings.length > 0 && (
        <Alert>
          <AlertDescription>
            {t("warningsIncluded", {
              providers: summary.warnings
                .map((w) => name(w.provider_id))
                .join(", "),
            })}
          </AlertDescription>
        </Alert>
      )}

      <section
        aria-label={t("title")}
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Card>
          <CardHeader>
            <p className="text-muted-foreground text-xs tracking-widest uppercase">
              {t("total")}
            </p>
            <CardTitle className="font-serif text-3xl">
              <Amount
                value={summary.total_value}
                locale={locale}
                hidden={hidden}
              />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <p className="text-muted-foreground text-xs tracking-widest uppercase">
              {t("gain")}
            </p>
            <CardTitle className="text-xl">
              <Delta
                gain={summary.unrealized_gain}
                locale={locale}
                hidden={hidden}
              />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <p className="text-muted-foreground text-xs tracking-widest uppercase">
              {t("change")}
            </p>
            <CardTitle className="text-xl">
              <Delta
                gain={summary.change_ytd}
                locale={locale}
                hidden={hidden}
              />
            </CardTitle>
            <p className="text-muted-foreground text-xs">{t("changeNote")}</p>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <p className="text-muted-foreground text-xs tracking-widest uppercase">
              {t("cash")}
            </p>
            <CardTitle className="text-xl">
              <Amount
                value={summary.cash_total}
                locale={locale}
                hidden={hidden}
              />
            </CardTitle>
            <p className="text-muted-foreground text-xs">
              {t("cashWeight", {
                weight: formatPercent(summary.cash_weight, locale),
              })}
            </p>
          </CardHeader>
        </Card>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="font-serif text-2xl">
              {t("allocation")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <PieChart
              locale={locale}
              label={t("allocation")}
              slices={allocationWithCashAsFixedIncome(summary.allocation).map(
                (a) => ({
                  key: a.key,
                  label: ta(a.key),
                  weight: a.weight,
                  value: (
                    <Amount value={a.value} locale={locale} hidden={hidden} />
                  ),
                }),
              )}
            />
          </CardContent>
        </Card>

        {mix.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="font-serif text-2xl">{t("mix")}</CardTitle>
            </CardHeader>
            <CardContent>
              <NestedPieChart
                locale={locale}
                label={t("mix")}
                groups={mix.map((g) => ({
                  key: g.key,
                  label: ta(g.key),
                  weight: g.weight,
                  value: (
                    <Amount
                      value={{ amount: g.value, currency: "EUR" }}
                      locale={locale}
                      hidden={hidden}
                    />
                  ),
                  children: g.children.map((c) => ({
                    key: c.key,
                    label: c.key === "cash" ? ta("cash") : tp(`kind.${c.key}`),
                    weight: c.weight,
                    value: (
                      <Amount
                        value={{ amount: c.value, currency: "EUR" }}
                        locale={locale}
                        hidden={hidden}
                      />
                    ),
                  })),
                }))}
              />
            </CardContent>
          </Card>
        )}

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="font-serif text-2xl">
              {t("providers")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-4">
              {summary.by_provider.map((p) => {
                const status = statusOf(p.provider_id);
                const warning = warned.get(p.provider_id);
                return (
                  <li
                    key={p.provider_id}
                    className="flex flex-col gap-1 text-sm"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="font-medium">
                        <ProviderMark
                          providerId={p.provider_id}
                          name={name(p.provider_id)}
                        />
                      </span>
                      <span className="tabular-nums">
                        <Amount
                          value={p.value}
                          locale={locale}
                          hidden={hidden}
                        />{" "}
                        · {formatPercent(p.weight, locale)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className={STATUS_TONE[status]}>
                        {tp(`status.${status}`)}
                      </Badge>
                      {warning && (
                        <span className="text-muted-foreground">
                          {t(`warning.${warning.code}`, {
                            date: warning.as_of
                              ? formatDateTime(warning.as_of, locale)
                              : "",
                          })}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
