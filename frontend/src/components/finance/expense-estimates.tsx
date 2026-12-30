import { ConceptRow, period } from "@/components/finance/concept-row";
import { EstimateEditor } from "@/components/finance/estimate-editor";
import {
  EstimateRow,
  Facts,
  Figure,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import type {
  ExpenseBreakdown,
  ExpenseConcept,
  FinancialProfile,
} from "@/lib/api/generated";
import { groupExpenses } from "@/lib/estimates";

function ConceptList({
  concepts,
  profile,
  open = false,
  ctx,
}: {
  concepts: readonly ExpenseConcept[];
  profile: FinancialProfile;
  open?: boolean;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <ul className="divide-y border-t">
      {concepts.map((concept) => (
        <ConceptRow
          key={concept.key}
          concept={concept}
          profile={profile}
          section="gastos"
          open={open}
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
        actions={
          <EstimateEditor
            rowKey="other-spending"
            name={t("kind.other-spending")}
            type="other"
            row={row}
            detected={{
              kind: "other-spending",
              amount: other?.annual,
              frequency: other?.annual ? "annual" : null,
            }}
            heading="gastos-title"
            ctx={ctx}
          />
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
          <ConceptList
            concepts={groups[name]}
            profile={profile}
            open={name === "candidates"}
            ctx={ctx}
          />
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
                section="gastos"
                open={expenses.cancelled.includes(concept)}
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
  const waiting = loans.filter((c) => expenses.candidates.includes(c));
  if (!loans.length)
    return <p className="text-muted-foreground text-sm">{ctx.t("noLoans")}</p>;
  return (
    <ul className="divide-y border-t">
      {loans.map((concept) => (
        <ConceptRow
          key={concept.key}
          concept={concept}
          profile={profile}
          section="prestamos"
          open={waiting.includes(concept)}
          ctx={ctx}
        />
      ))}
    </ul>
  );
}
