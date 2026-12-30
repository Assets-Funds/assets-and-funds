import { EstimateEditor } from "@/components/finance/estimate-editor";
import {
  EstimateRow,
  Facts,
  Figure,
  Movements,
  Private,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import type { FinancialProfile, IncomeEstimate } from "@/lib/api/generated";
import { formatDate, formatPercent } from "@/lib/format";

const INCOME_KINDS = ["base-salary", "variable-pay", "other-income"] as const;

function IncomeRow({
  kind,
  profile,
  income,
  ctx,
}: {
  kind: (typeof INCOME_KINDS)[number];
  profile: FinancialProfile;
  income: IncomeEstimate;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t, locale } = ctx;
  const row = profile.values.find((v) => v.key === kind);
  const value = row?.override ?? row?.suggestion;
  const takeHome = income.take_home.items.find((i) => i.kind === kind);
  const sources = income.sources.filter((s) => s.kind === kind);
  const unit = (frequency: string, basis: string | null | undefined) =>
    [t(`frequency.${frequency}`), basis ? t(`basis.${basis}`) : null]
      .filter(Boolean)
      .join(" · ");

  // without a stored value, what the estimate observed
  const figure = value ? (
    <Figure
      value={{ amount: value.amount, currency: value.currency }}
      unit={unit(value.frequency, value.basis)}
      ctx={ctx}
    />
  ) : takeHome?.annual_net ? (
    <Figure
      value={{ amount: takeHome.annual_net, currency: "EUR" }}
      unit={unit("annual", "net")}
      ctx={ctx}
    />
  ) : (
    <span className="text-muted-foreground">{ctx.noData}</span>
  );
  const origin = row ? row.origin : (takeHome?.origin ?? null);
  const suggestion = row?.suggestion;

  return (
    <EstimateRow
      name={t(`kind.${kind}`)}
      origin={origin}
      flagged={sources.some((s) => s.review.length > 0)}
      figure={figure}
      actions={
        <EstimateEditor
          rowKey={kind}
          name={t(`kind.${kind}`)}
          type="income"
          row={row}
          detected={{
            kind,
            amount: takeHome?.annual_net,
            frequency: takeHome?.annual_net ? "annual" : null,
            basis: takeHome?.annual_net ? "net" : null,
          }}
          heading="ingresos-title"
          ctx={ctx}
        />
      }
      ctx={ctx}
    >
      {(row || sources.length > 0) && (
        <>
          <Facts
            items={[
              [
                t("suggestion"),
                suggestion ? (
                  <Figure
                    key="suggestion"
                    value={{
                      amount: suggestion.amount,
                      currency: suggestion.currency,
                    }}
                    unit={unit(suggestion.frequency, suggestion.basis)}
                    ctx={ctx}
                  />
                ) : (
                  t("noSuggestion")
                ),
              ],
            ]}
          />
          {sources.map((source, i) => (
            <div key={i} className="flex flex-col gap-2 border-t pt-2">
              <p className="font-medium">{source.payer ?? t("unknownPayer")}</p>
              <Facts
                items={[
                  [
                    t("period"),
                    `${formatDate(source.coverage_start, locale)} – ${formatDate(source.coverage_end, locale)}`,
                  ],
                  [t("confidence"), t(`level.${source.confidence}`)],
                ]}
              />
              {source.review.length > 0 && (
                <ul aria-label={t("reasons")} className="list-disc pl-4">
                  {source.review.map((reason) => (
                    <li key={reason}>{t(`sourceReview.${reason}`)}</li>
                  ))}
                </ul>
              )}
              <Movements items={source.movements} ctx={ctx} />
            </div>
          ))}
        </>
      )}
    </EstimateRow>
  );
}

/** Net pay a year, the deductions behind it and one row per kind of income. */
export function IncomeEstimates({
  profile,
  income,
  ctx,
}: {
  profile: FinancialProfile;
  income: IncomeEstimate;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t, locale } = ctx;
  const { total } = income.take_home;
  const rate = profile.personal.deduction_rate;
  return (
    <>
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="text-muted-foreground">{t("netPerYear")}</span>
        <span className="font-serif text-2xl">
          {total === null ? (
            <span className="text-muted-foreground">{ctx.noData}</span>
          ) : (
            <Figure value={{ amount: total, currency: "EUR" }} ctx={ctx} />
          )}
        </span>
      </p>
      <p className="text-muted-foreground text-sm">
        {rate ? (
          <>
            {t("ownRate")}{" "}
            <Private value={formatPercent(rate, locale)} ctx={ctx} />
          </>
        ) : (
          t("defaultRate")
        )}
      </p>
      {income.review.length > 0 && (
        <ul className="text-muted-foreground list-disc pl-4 text-sm">
          {income.review.map((reason) => (
            <li key={reason}>{t(`incomeReview.${reason}`)}</li>
          ))}
        </ul>
      )}
      <ul className="divide-y border-t">
        {INCOME_KINDS.map((kind) => (
          <IncomeRow
            key={kind}
            kind={kind}
            profile={profile}
            income={income}
            ctx={ctx}
          />
        ))}
      </ul>
    </>
  );
}
