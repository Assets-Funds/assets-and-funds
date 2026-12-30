import { getLocale, getTranslations } from "next-intl/server";
import { ApiErrorState } from "@/components/finance/api-error-state";
import {
  Facts,
  LockedEdit,
  Private,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import {
  ExpenseEstimates,
  LoanEstimates,
} from "@/components/finance/expense-estimates";
import { IncomeEstimates } from "@/components/finance/income-estimates";
import {
  PersonalDataForm,
  type PersonalFormLabels,
} from "@/components/finance/personal-data-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import type { PersonalData } from "@/lib/api/generated";
import { fractionToPercent, groupExpenses } from "@/lib/estimates";
import { formatDate, formatPercent, type Locale } from "@/lib/format";
import { getPrivacy } from "@/lib/preferences";
import { PROVINCES } from "@/lib/provinces";

function Block({
  id,
  title,
  lockedReason,
  children,
}: {
  id: string;
  title: string;
  /** Why the "Edit" buttons of the section are disabled, when they are. */
  lockedReason?: string | false;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex scroll-mt-20 flex-col gap-3 border p-4 sm:p-6"
    >
      {/* focusable: it takes the focus when a corrected row moves */}
      <h3
        id={`${id}-title`}
        tabIndex={-1}
        className="focus-ring w-fit font-serif text-xl outline-none"
      >
        {title}
      </h3>
      {lockedReason && (
        <p id={`${id}-title-locked`} className="text-muted-foreground text-sm">
          {lockedReason}
        </p>
      )}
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
          <Private
            key="rate"
            value={
              deduction_rate ? formatPercent(deduction_rate, locale) : null
            }
            ctx={ctx}
          />,
        ],
      ]}
    />
  );
  return (
    <>
      {ctx.hidden ? (
        <>
          {facts}
          <LockedEdit
            heading="datos-personales-title"
            name={t("personalTitle")}
            ctx={ctx}
          />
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

/** Stands in for the estimates while they load. */
export function EstimatesSkeleton({
  label,
}: {
  label: string;
}): React.JSX.Element {
  return (
    <div role="status" className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/**
 * The data the projection starts from: personal data, income, expenses and loans, each with its
 * evidence behind a disclosure. A failed estimate only takes down its own sections.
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

  const lockedReason = hidden && t("editLocked");
  // without loans there is no button to explain
  const hasLoans = expenses.ok && groupExpenses(expenses.data).loans.length > 0;

  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-serif text-2xl">{t("title")}</h2>
      {!profile.ok ? (
        <ApiErrorState error={profile.error} />
      ) : (
        <>
          <Block
            id="datos-personales"
            title={t("personalTitle")}
            lockedReason={lockedReason}
          >
            <PersonalFacts personal={profile.data.personal} ctx={ctx} />
          </Block>
          <Block
            id="ingresos"
            title={t("incomeTitle")}
            lockedReason={income.ok && lockedReason}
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
            lockedReason={expenses.ok && lockedReason}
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
          <Block
            id="prestamos"
            title={t("loansTitle")}
            lockedReason={hasLoans && lockedReason}
          >
            {expenses.ok ? (
              <LoanEstimates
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
  );
}
