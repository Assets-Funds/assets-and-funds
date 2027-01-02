import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Amount } from "@/components/finance/amount";
import { ApiErrorState } from "@/components/finance/api-error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import { formatDateTime, type Locale } from "@/lib/format";
import { getPrivacy } from "@/lib/preferences";
import { monthlySavings } from "@/lib/simulation";

const linkClass = "text-link focus-ring w-fit underline underline-offset-4";

// one labelled figure of the block
function Figure({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="flex flex-col gap-1">{children}</dd>
    </div>
  );
}

/** Placeholder of the block while it loads. */
export function SimulationStartSkeleton({
  label,
}: {
  label: string;
}): React.JSX.Element {
  return (
    <div role="status" className="flex flex-col gap-2 border-b pb-5">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-4 w-3/4" />
    </div>
  );
}

/**
 * Where a projection starts from: wealth before loans, estimated monthly savings and the date of
 * the data. A failed read only takes its own figure.
 */
export async function SimulationStart(): Promise<React.JSX.Element> {
  const client = await getApiClient();
  const [summary, income, expenses] = await Promise.all([
    attempt(client.getSummary()),
    attempt(client.getProfileIncome()),
    attempt(client.getProfileExpenses()),
  ]);
  const t = await getTranslations("simulation.start");
  const tp = await getTranslations("privacy");
  const locale = (await getLocale()) as Locale;
  const hidden = await getPrivacy();

  const money = (amount: string, noData?: string) => (
    <span className="font-serif text-[22px] leading-tight">
      <Amount
        value={{ amount, currency: "EUR" }}
        locale={locale}
        hidden={hidden}
        hiddenLabel={tp("amountHidden")}
        noData={noData}
      />
    </span>
  );

  const savingsFigure = (): React.ReactNode => {
    if (!income.ok) return <ApiErrorState error={income.error} />;
    if (!expenses.ok) return <ApiErrorState error={expenses.error} />;
    const net = income.data.take_home.total;
    const spending = expenses.data.annual_total;
    const savings = monthlySavings(net, spending);
    if (savings !== null) return money(savings);
    return (
      <>
        <span className="text-muted-foreground font-serif text-[22px] leading-tight">
          {tp("noData")}
        </span>
        {net === null && (
          <Link href="/perfil#ingresos" className={`${linkClass} text-sm`}>
            {t("reviewIncome")}
          </Link>
        )}
        {spending === null && (
          <Link href="/perfil#gastos" className={`${linkClass} text-sm`}>
            {t("reviewExpenses")}
          </Link>
        )}
      </>
    );
  };

  return (
    <section
      aria-labelledby="simulation-start"
      className="flex flex-col gap-2 border-b pb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-6 lg:flex-col lg:items-stretch"
    >
      <h2 id="simulation-start" className="sr-only">
        {t("title")}
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:gap-8 lg:gap-3">
        <Figure label={t("wealth")}>
          {summary.ok ? (
            money(
              summary.data.total_value.amount,
              summary.data.warnings.length ? tp("noData") : undefined,
            )
          ) : (
            <ApiErrorState error={summary.error} />
          )}
        </Figure>
        <Figure label={t("savings")}>{savingsFigure()}</Figure>
      </dl>
      <p className="text-muted-foreground text-xs leading-relaxed sm:max-w-[34ch] sm:text-right lg:max-w-none lg:text-left">
        {t("note")}{" "}
        {summary.ok &&
          `${t("asOf", { date: formatDateTime(summary.data.as_of, locale) })}. `}
        <Link href="/perfil" className={linkClass}>
          {t("review")}
        </Link>
      </p>
    </section>
  );
}
