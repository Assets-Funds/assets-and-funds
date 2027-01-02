import { CandidateTreatment } from "@/components/finance/candidate-treatment";
import { EstimateEditor } from "@/components/finance/estimate-editor";
import {
  EstimateRow,
  Facts,
  Figure,
  Movements,
  Private,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import type {
  ExpenseBreakdown,
  ExpenseConcept,
  FinancialProfile,
} from "@/lib/api/generated";
import { conceptPlace, needsReview, prefillValueForm } from "@/lib/estimates";
import { formatDate, formatPercent } from "@/lib/format";

/** A range of days, as the details show it. */
export const period = (
  from: string,
  to: string,
  ctx: EstimateContext,
): string => `${formatDate(from, ctx.locale)} – ${formatDate(to, ctx.locale)}`;

/** The effective figure of a concept: the manual value, the suggestion or what was detected. */
function conceptFigure(
  concept: ExpenseConcept,
  profile: FinancialProfile,
  ctx: EstimateContext,
): React.ReactNode {
  const row = profile.values.find((v) => v.key === concept.key);
  const value = row?.override ?? row?.suggestion;
  const amount = value?.amount ?? concept.amount;
  const frequency = value?.frequency ?? concept.cadence;
  if (amount === null) return null;
  return (
    <Figure
      value={{ amount, currency: value?.currency ?? "EUR" }}
      unit={frequency ? ctx.t(`frequency.${frequency}`) : undefined}
      stacked
      ctx={ctx}
    />
  );
}

/** One subscription, bill or loan, with its figure and evidence. */
export function ConceptRow({
  concept,
  profile,
  expenses,
  ctx,
}: {
  concept: ExpenseConcept;
  profile: FinancialProfile;
  /** Says where the concept counts. */
  expenses: ExpenseBreakdown;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t, locale } = ctx;
  const row = profile.values.find((v) => v.key === concept.key);
  const suggestion = row?.suggestion;
  const days = concept.movements.map((m) => m.booking_date).sort();
  const [from, to] = suggestion
    ? [suggestion.coverage_start, suggestion.coverage_end]
    : [days[0], days.at(-1)];
  const terms = concept.loan_terms;
  const principal = terms?.remaining_principal;
  const place = conceptPlace(expenses, concept);
  const cancelled = expenses.cancelled.includes(concept);
  const note = {
    counted: null,
    other: null,
    candidate: t("alreadyCounted"),
    excluded: t(`status.${cancelled ? "cancelled" : "ignored"}`),
  }[place];

  const name = concept.label ?? t("unnamed");
  const value = row?.override ?? suggestion;
  // ignored or counted as other spending: the backend keeps no suggestion until it is restored
  const noSuggestionYet =
    !suggestion && row?.override && concept.movements.length > 0;
  const detected = {
    kind: concept.purpose,
    amount: concept.amount,
    frequency: concept.cadence,
    loanTerms: concept.loan_terms,
  };

  return (
    <EstimateRow
      rowKey={concept.key}
      name={name}
      origin={row ? row.origin : concept.origin}
      review={needsReview(concept.flags, place)}
      notes={note ? [note] : []}
      figure={conceptFigure(concept, profile, ctx)}
      actions={
        <EstimateEditor
          rowKey={concept.key}
          name={name}
          type="expense"
          row={row}
          detected={detected}
          heading="gastos-title"
          // a candidate or a cancelled one moves when saved, whatever is saved
          place={
            place === "candidate" || cancelled || !concept.purpose
              ? null
              : {
                  kind: concept.purpose,
                  treatment: value?.treatment ?? "count",
                  end_date: value?.end_date ?? "",
                }
          }
          hasMovements={concept.movements.length > 0}
          ctx={ctx}
        />
      }
      ctx={ctx}
    >
      <Facts
        items={[
          ...(concept.purpose === "loan"
            ? [
                [
                  t("principal"),
                  principal ? (
                    <Figure key="principal" value={principal} ctx={ctx} />
                  ) : (
                    ctx.noData
                  ),
                ] as const,
              ]
            : []),
          ...(noSuggestionYet
            ? []
            : ([
                [
                  t("suggestion"),
                  suggestion ? (
                    <Figure
                      key="suggestion"
                      value={{
                        amount: suggestion.amount,
                        currency: suggestion.currency,
                      }}
                      unit={t(`frequency.${suggestion.frequency}`)}
                      ctx={ctx}
                    />
                  ) : (
                    t("noSuggestion")
                  ),
                ],
              ] as const)),
          [t("period"), from && to ? period(from, to, ctx) : ctx.noData],
          [
            t("confidence"),
            concept.confidence ? t(`level.${concept.confidence}`) : ctx.noData,
          ],
          ...(row?.override
            ? [
                [
                  t("treatment"),
                  t(`treatments.${row.override.treatment ?? "count"}`),
                ] as const,
              ]
            : []),
          ...(terms
            ? ([
                [
                  t("principalAsOf"),
                  <Private
                    key="as-of"
                    value={
                      terms.principal_as_of &&
                      formatDate(terms.principal_as_of, locale)
                    }
                    ctx={ctx}
                  />,
                ],
                [
                  t("interestRate"),
                  <Private
                    key="rate"
                    value={
                      terms.interest_rate &&
                      formatPercent(terms.interest_rate, locale)
                    }
                    ctx={ctx}
                  />,
                ],
                [
                  t("endDate"),
                  <Private
                    key="end"
                    value={terms.end_date && formatDate(terms.end_date, locale)}
                    ctx={ctx}
                  />,
                ],
              ] as const)
            : []),
        ]}
      />
      {concept.flags.length > 0 && (
        <ul aria-label={t("reasons")} className="text-warning list-disc pl-4">
          {concept.flags.map((flag) => (
            <li key={flag}>{t(`flags.${flag}`)}</li>
          ))}
        </ul>
      )}
      {place === "candidate" && (
        <CandidateTreatment
          rowKey={concept.key}
          // privacy mode sends no value to the browser
          values={
            ctx.hidden
              ? null
              : prefillValueForm(
                  row,
                  detected,
                  locale,
                  new Date().toISOString().slice(0, 10),
                )
          }
          heading="gastos-title"
          labels={{
            field: t("treatmentField"),
            options: {
              count: t("treatments.count"),
              residual: t("treatments.residual"),
              ignore: t("treatments.ignore"),
            },
            save: t("save"),
            saved: t("valueSaved"),
            failed: t("saveFailed"),
            rejected: t("saveRejected"),
            incomplete: t("treatmentIncomplete"),
          }}
        />
      )}
      <Movements items={concept.movements} ctx={ctx} />
    </EstimateRow>
  );
}
