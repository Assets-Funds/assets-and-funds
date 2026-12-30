import { EstimateEditor } from "@/components/finance/estimate-editor";
import {
  EstimateRow,
  Facts,
  Figure,
  Movements,
  Private,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import type { ExpenseConcept, FinancialProfile } from "@/lib/api/generated";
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
  if (amount === null)
    return <span className="text-muted-foreground">{ctx.noData}</span>;
  return (
    <Figure
      value={{ amount, currency: value?.currency ?? "EUR" }}
      unit={frequency ? ctx.t(`frequency.${frequency}`) : undefined}
      ctx={ctx}
    />
  );
}

/** One subscription, bill or loan, with its figure and evidence. */
export function ConceptRow({
  concept,
  profile,
  status,
  section,
  open = false,
  ctx,
}: {
  concept: ExpenseConcept;
  profile: FinancialProfile;
  status?: string;
  /** Id of the section that lists it. */
  section: "gastos" | "prestamos";
  /** It waits for review or no longer counts, so saving it moves it. */
  open?: boolean;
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
  const payment = conceptFigure(concept, profile, ctx);
  const unknown = <span className="text-muted-foreground">{ctx.noData}</span>;

  const name = concept.label ?? t("unnamed");
  const value = row?.override ?? suggestion;
  // ignored or counted as other spending: the backend keeps no suggestion until it is restored
  const noSuggestionYet =
    !suggestion && row?.override && concept.movements.length > 0;

  return (
    <EstimateRow
      name={name}
      origin={row ? row.origin : concept.origin}
      flagged={concept.flags.length > 0}
      status={status}
      figure={
        concept.purpose === "loan" ? (
          <Facts
            items={[
              [t("payment"), payment],
              [
                t("principal"),
                principal ? (
                  <Figure key="principal" value={principal} ctx={ctx} />
                ) : (
                  unknown
                ),
              ],
            ]}
          />
        ) : (
          payment
        )
      }
      actions={
        <EstimateEditor
          rowKey={concept.key}
          name={name}
          type="expense"
          row={row}
          detected={{
            kind: concept.purpose,
            amount: concept.amount,
            frequency: concept.cadence,
            loanTerms: concept.loan_terms,
          }}
          heading={`${section}-title`}
          place={
            open || !concept.purpose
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
        <ul aria-label={t("reasons")} className="list-disc pl-4">
          {concept.flags.map((flag) => (
            <li key={flag}>{t(`flags.${flag}`)}</li>
          ))}
        </ul>
      )}
      <Movements items={concept.movements} ctx={ctx} />
    </EstimateRow>
  );
}
