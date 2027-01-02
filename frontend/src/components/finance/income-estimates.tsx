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
import { needsReview } from "@/lib/estimates";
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
  const details = row || sources.length > 0;
  // the row says the basis under its name, and the frequency under the amount
  const basis = value ? value.basis : takeHome?.annual_net ? "net" : null;

  // without a stored value, what the estimate observed
  const figure = value ? (
    <Figure
      value={{ amount: value.amount, currency: value.currency }}
      unit={t(`frequency.${value.frequency}`)}
      stacked
      ctx={ctx}
    />
  ) : takeHome?.annual_net ? (
    <Figure
      value={{ amount: takeHome.annual_net, currency: "EUR" }}
      unit={t("frequency.annual")}
      stacked
      ctx={ctx}
    />
  ) : null;
  const origin = row ? row.origin : (takeHome?.origin ?? null);
  const suggestion = row?.suggestion;

  return (
    <EstimateRow
      rowKey={kind}
      name={t(`kind.${kind}`)}
      origin={origin}
      review={needsReview(sources.flatMap((s) => s.review))}
      notes={basis ? [t(`basis.${basis}`)] : []}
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
          adds={!details}
          ctx={ctx}
        />
      }
      ctx={ctx}
    >
      {details && (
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

/** The deductions behind the net pay and one row per kind of income. */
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
  const rate = profile.personal.deduction_rate;
  return (
    <>
      {rate && (
        <p className="text-muted-foreground text-sm">
          {t("ownRate")}{" "}
          <Private value={formatPercent(rate, locale)} ctx={ctx} />
        </p>
      )}
      {income.review.length > 0 && (
        <ul className="text-muted-foreground list-disc pl-4 text-sm">
          {income.review.map((reason) => (
            <li key={reason}>{t(`incomeReview.${reason}`)}</li>
          ))}
        </ul>
      )}
      <ul>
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
