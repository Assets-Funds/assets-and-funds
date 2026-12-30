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
import { groupExpenses } from "@/lib/estimates";
import { formatDate, formatPercent } from "@/lib/format";

const period = (from: string, to: string, ctx: EstimateContext): string =>
  `${formatDate(from, ctx.locale)} – ${formatDate(to, ctx.locale)}`;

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

function ConceptRow({
  concept,
  profile,
  status,
  ctx,
}: {
  concept: ExpenseConcept;
  profile: FinancialProfile;
  status?: string;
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

  return (
    <EstimateRow
      name={concept.label ?? t("unnamed")}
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
      ctx={ctx}
    >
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
                unit={t(`frequency.${suggestion.frequency}`)}
                ctx={ctx}
              />
            ) : (
              t("noSuggestion")
            ),
          ],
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

function ConceptList({
  concepts,
  profile,
  ctx,
}: {
  concepts: readonly ExpenseConcept[];
  profile: FinancialProfile;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <ul className="divide-y border-t">
      {concepts.map((concept) => (
        <ConceptRow
          key={concept.key}
          concept={concept}
          profile={profile}
          ctx={ctx}
        />
      ))}
    </ul>
  );
}

function OtherSpendingRow({
  profile,
  expenses,
  ctx,
}: {
  profile: FinancialProfile;
  expenses: ExpenseBreakdown;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t } = ctx;
  const other = expenses.other_spending;
  const row = profile.values.find((v) => v.key === "other-spending");
  const value = row?.override ?? row?.suggestion;
  const amount = value?.amount ?? other?.annual ?? null;
  const items = other?.items ?? [];
  const suggestion = row?.suggestion;
  return (
    <ul className="divide-y border-t">
      <EstimateRow
        name={t("kind.other-spending")}
        origin={row ? row.origin : amount === null ? null : "inferred"}
        figure={
          amount === null ? (
            <span className="text-muted-foreground">{ctx.noData}</span>
          ) : (
            <Figure
              value={{ amount, currency: value?.currency ?? "EUR" }}
              unit={t(`frequency.${value?.frequency ?? "annual"}`)}
              ctx={ctx}
            />
          )
        }
        ctx={ctx}
      >
        {(row || other) && (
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
                    unit={t(`frequency.${suggestion.frequency}`)}
                    ctx={ctx}
                  />
                ) : (
                  t("noSuggestion")
                ),
              ],
              [
                t("period"),
                suggestion
                  ? period(
                      suggestion.coverage_start,
                      suggestion.coverage_end,
                      ctx,
                    )
                  : ctx.noData,
              ],
              [
                t("confidence"),
                suggestion ? t(`level.${suggestion.confidence}`) : ctx.noData,
              ],
              [
                t("observed"),
                other ? (
                  <Figure
                    key="observed"
                    value={{ amount: other.observed, currency: "EUR" }}
                    ctx={ctx}
                  />
                ) : (
                  ctx.noData
                ),
              ],
            ]}
          />
        )}
      </EstimateRow>
      {items.length > 0 && (
        <li className="pl-4">
          <ConceptList concepts={items} profile={profile} ctx={ctx} />
        </li>
      )}
    </ul>
  );
}

/** Spending a year, the recurring expenses by type, the rest and what is not counted. */
export function ExpenseEstimates({
  profile,
  expenses,
  ctx,
}: {
  profile: FinancialProfile;
  expenses: ExpenseBreakdown;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t } = ctx;
  const groups = groupExpenses(expenses);
  const open = (["subscriptions", "bills", "candidates"] as const).filter(
    (name) => groups[name].length > 0,
  );
  const total = expenses.annual_total;
  const detected = open.length || groups.excluded.length;
  return (
    <>
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="text-muted-foreground">{t("spendingPerYear")}</span>
        <span className="font-serif text-2xl">
          {total === null ? (
            <span className="text-muted-foreground">{ctx.noData}</span>
          ) : (
            <Figure value={{ amount: total, currency: "EUR" }} ctx={ctx} />
          )}
        </span>
      </p>
      {!detected && !groups.otherItems.length && !groups.loans.length ? (
        <p className="text-muted-foreground text-sm">{t("noExpenses")}</p>
      ) : (
        total === null && (
          <p className="text-muted-foreground text-sm">
            {t("spendingUnknown")}
          </p>
        )
      )}
      {open.map((name) => (
        <div key={name} className="flex flex-col gap-1">
          <h4 className="text-sm font-medium">{t(`group.${name}`)}</h4>
          <ConceptList concepts={groups[name]} profile={profile} ctx={ctx} />
        </div>
      ))}
      <OtherSpendingRow profile={profile} expenses={expenses} ctx={ctx} />
      {groups.excluded.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            {t("group.excluded")} ({groups.excluded.length})
          </summary>
          <ul className="mt-2 divide-y border-t">
            {groups.excluded.map((concept) => (
              <ConceptRow
                key={concept.key}
                concept={concept}
                profile={profile}
                status={t(
                  `status.${expenses.cancelled.includes(concept) ? "cancelled" : "ignored"}`,
                )}
                ctx={ctx}
              />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** The loans that count or wait for review, with their payment and what is still owed. */
export function LoanEstimates({
  profile,
  expenses,
  ctx,
}: {
  profile: FinancialProfile;
  expenses: ExpenseBreakdown;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { loans } = groupExpenses(expenses);
  if (!loans.length)
    return <p className="text-muted-foreground text-sm">{ctx.t("noLoans")}</p>;
  return <ConceptList concepts={loans} profile={profile} ctx={ctx} />;
}
