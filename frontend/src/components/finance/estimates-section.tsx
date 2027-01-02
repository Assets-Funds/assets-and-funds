import { EyeOff } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { ApiErrorState } from "@/components/finance/api-error-state";
import {
  Facts,
  Figure,
  LockedEdit,
  Private,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import { ExpenseEstimates } from "@/components/finance/expense-estimates";
import { IncomeEstimates } from "@/components/finance/income-estimates";
import {
  PersonalDataForm,
  type PersonalFormLabels,
} from "@/components/finance/personal-data-form";
import { ProfileSummary } from "@/components/finance/profile-summary";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import type { PersonalData } from "@/lib/api/generated";
import { fractionToPercent, rowsToReview } from "@/lib/estimates";
import { formatDate, formatPercent, type Locale } from "@/lib/format";
import { getPrivacy } from "@/lib/preferences";
import { PROVINCES } from "@/lib/provinces";

function Block({
  id,
  title,
  total,
  children,
}: {
  id: string;
  title: string;
  /** The figure of the whole section, with its unit. */
  total?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="relative flex scroll-mt-20 flex-col gap-3"
    >
      <div className="border-foreground flex flex-wrap items-baseline justify-between gap-x-3 border-b pb-2.5">
        {/* focusable: it takes the focus when a corrected row moves */}
        <h3
          id={`${id}-title`}
          tabIndex={-1}
          className="focus-ring w-fit font-serif text-[22px] font-medium outline-none"
        >
          {title}
        </h3>
        {total}
      </div>
      {children}
    </section>
  );
}

const personalLabels = ({ t }: EstimateContext): PersonalFormLabels => ({
  title: t("personalTitle"),
  edit: t("edit"),
  save: t("save"),
  cancel: t("cancel"),
  saved: t("personalSaved"),
  failed: t("saveFailed"),
  rejected: t("saveRejected"),
  rateDescription: t("rateDescription"),
  fields: {
    age: t("age"),
    province: t("province"),
    city: t("city"),
    deduction_rate: t("deductionRatePercent"),
  },
  errors: {
    age: t("fieldErrors.age"),
    province: t("fieldErrors.province"),
    city: t("fieldErrors.city"),
    deduction_rate: t("fieldErrors.deduction_rate"),
  },
});

function PersonalFacts({
  personal,
  ctx,
}: {
  personal: PersonalData;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t, locale } = ctx;
  const { age, age_as_of, city, province, deduction_rate } = personal;
  const ageText =
    age == null
      ? null
      : [
          t("ageValue", { age }),
          age_as_of && t("asOf", { date: formatDate(age_as_of, locale) }),
        ]
          .filter(Boolean)
          .join(" · ");
  const place = [city, PROVINCES.find((p) => p.code === province)?.name]
    .filter(Boolean)
    .join(", ");
  const facts = (
    <Facts
      items={[
        [t("age"), <Private key="age" value={ageText} ctx={ctx} />],
        [
          t("residence"),
          <Private key="place" value={place || null} ctx={ctx} />,
        ],
        [
          t("deductionRate"),
          deduction_rate ? (
            <Private
              key="rate"
              value={formatPercent(deduction_rate, locale)}
              ctx={ctx}
            />
          ) : (
            <span key="rate" className="text-muted-foreground">
              {t("byDefault")}
            </span>
          ),
        ],
      ]}
    />
  );
  return (
    <>
      {ctx.hidden ? (
        <>
          {facts}
          <LockedEdit name={t("personalTitle")} inHeader ctx={ctx} />
        </>
      ) : (
        <PersonalDataForm
          view={facts}
          labels={personalLabels(ctx)}
          provinces={[
            { value: "", label: ctx.noData },
            ...PROVINCES.map((p) => ({ value: p.code, label: p.name })).sort(
              (a, b) => a.label.localeCompare(b.label, locale),
            ),
          ]}
          values={{
            age: age == null ? "" : String(age),
            province: province ?? "",
            city: city ?? "",
            deduction_rate: deduction_rate
              ? fractionToPercent(deduction_rate, locale)
              : "",
          }}
        />
      )}
      <p className="text-muted-foreground text-sm">{t("personalNote")}</p>
    </>
  );
}

function Total({
  amount,
  unit,
  ctx,
}: {
  amount: string | null;
  unit: string;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <p className="ml-auto font-serif text-xl">
      {amount === null ? (
        <span className="text-muted-foreground">{ctx.noData}</span>
      ) : (
        <Figure value={{ amount, currency: "EUR" }} ctx={ctx} />
      )}{" "}
      <span className="text-muted-foreground font-sans text-xs">{unit}</span>
    </p>
  );
}

// the areas of the page grid: the summary leads on a phone and stands on the right from `lg`
const SUMMARY_AREA = "lg:col-start-2 lg:row-span-2 lg:row-start-1";
const DATA_AREA =
  "flex min-w-0 flex-col gap-8 lg:col-start-1 lg:row-span-2 lg:row-start-2";

/** Stands in for the summary and the estimates while they load. */
export function EstimatesSkeleton({
  label,
}: {
  label: string;
}): React.JSX.Element {
  return (
    <>
      <div role="status" className={SUMMARY_AREA}>
        <span className="sr-only">{label}</span>
        <Skeleton className="h-64 w-full" />
      </div>
      <div className={DATA_AREA}>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </>
  );
}

/**
 * What the simulation uses and the data behind it: personal data, income and expenses, each with
 * its evidence behind a disclosure. A failed estimate only takes down its own section.
 */
export async function EstimatesSection(): Promise<React.JSX.Element> {
  const client = await getApiClient();
  const [t, tPrivacy, rawLocale, hidden, profile, income, expenses] =
    await Promise.all([
      getTranslations("estimates"),
      getTranslations("privacy"),
      getLocale(),
      getPrivacy(),
      attempt(client.getProfile()),
      attempt(client.getProfileIncome()),
      attempt(client.getProfileExpenses()),
    ]);
  const locale: Locale = rawLocale === "en-GB" ? "en-GB" : "es-ES";
  const ctx: EstimateContext = {
    t,
    locale,
    hidden,
    amountHidden: tPrivacy("amountHidden"),
    noData: tPrivacy("noData"),
  };

  // without the profile there are no rows to link to
  const review = profile.ok
    ? rowsToReview(
        income.ok ? income.data : null,
        expenses.ok ? expenses.data : null,
      ).map((row) => ({
        key: row.key,
        name:
          "income" in row
            ? t(`kind.${row.income}`)
            : (row.label ?? t("unnamed")),
      }))
    : [];

  return (
    <>
      <ProfileSummary
        net={income.ok ? income.data.take_home.total : null}
        spending={expenses.ok ? expenses.data.annual_total : null}
        review={review}
        className={SUMMARY_AREA}
        ctx={ctx}
      />
      <div className={DATA_AREA}>
        <h2 className="sr-only">{t("title")}</h2>
        {!profile.ok ? (
          <ApiErrorState error={profile.error} />
        ) : (
          <>
            {hidden && (
              <p
                id="edit-locked"
                className="bg-muted flex items-center gap-2 p-3 text-sm"
              >
                <EyeOff aria-hidden className="size-4 shrink-0" />
                {t("editLocked")}
              </p>
            )}
            <Block id="datos-personales" title={t("personalTitle")}>
              <PersonalFacts personal={profile.data.personal} ctx={ctx} />
            </Block>
            <Block
              id="ingresos"
              title={t("incomeTitle")}
              total={
                income.ok && (
                  <Total
                    amount={income.data.take_home.total}
                    unit={t("netPerYear")}
                    ctx={ctx}
                  />
                )
              }
            >
              {income.ok ? (
                <IncomeEstimates
                  profile={profile.data}
                  income={income.data}
                  ctx={ctx}
                />
              ) : (
                <ApiErrorState error={income.error} />
              )}
            </Block>
            <Block
              id="gastos"
              title={t("expensesTitle")}
              total={
                expenses.ok && (
                  <Total
                    amount={expenses.data.annual_total}
                    unit={t("spendingPerYear")}
                    ctx={ctx}
                  />
                )
              }
            >
              {expenses.ok ? (
                <ExpenseEstimates
                  profile={profile.data}
                  expenses={expenses.data}
                  ctx={ctx}
                />
              ) : (
                <ApiErrorState error={expenses.error} />
              )}
            </Block>
          </>
        )}
      </div>
    </>
  );
}
