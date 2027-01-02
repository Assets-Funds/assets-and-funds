import { ChevronDown } from "lucide-react";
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

const GROUPS = ["subscriptions", "bills", "loans"] as const;
const GROUP_TITLE = "text-muted-foreground text-xs font-medium";

function ConceptRows({
  concepts,
  profile,
  expenses,
  ctx,
}: {
  concepts: readonly ExpenseConcept[];
  profile: FinancialProfile;
  expenses: ExpenseBreakdown;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <>
      {concepts.map((concept) => (
        <ConceptRow
          key={concept.key}
          concept={concept}
          profile={profile}
          expenses={expenses}
          ctx={ctx}
        />
      ))}
    </>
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
  const suggestion = row?.suggestion;
  const details = row || other;
  return (
    <EstimateRow
      rowKey="other-spending"
      name={t("kind.other-spending")}
      origin={row ? row.origin : amount === null ? null : "inferred"}
      figure={
        amount === null ? null : (
          <Figure
            value={{ amount, currency: value?.currency ?? "EUR" }}
            unit={t(`frequency.${value?.frequency ?? "annual"}`)}
            stacked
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
          adds={!details}
          ctx={ctx}
        />
      }
      ctx={ctx}
    >
      {details && (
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
  );
}

/** The recurring expenses by type, loans included, the rest and what is not counted. */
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
  const rows = { profile, expenses, ctx };
  const detected = Object.values(groups).some((list) => list.length > 0);
  return (
    <>
      {!detected ? (
        <p className="text-muted-foreground text-sm">{t("noExpenses")}</p>
      ) : (
        expenses.annual_total === null && (
          <p className="text-muted-foreground text-sm">
            {t("spendingUnknown")}
          </p>
        )
      )}
      <div className="flex flex-col gap-4">
        {GROUPS.filter((name) => groups[name].length > 0).map((name) => (
          <div
            key={name}
            // the simulation's notes about loans link here
            id={name === "loans" ? "prestamos" : undefined}
            className="flex scroll-mt-20 flex-col"
          >
            <h4 className={GROUP_TITLE}>{t(`group.${name}`)}</h4>
            <ul>
              <ConceptRows concepts={groups[name]} {...rows} />
            </ul>
          </div>
        ))}
        <div className="flex flex-col">
          <h4 className={GROUP_TITLE}>{t("group.other")}</h4>
          <ul>
            <OtherSpendingRow {...rows} />
            {groups.otherItems.length > 0 && (
              <li>
                <ul className="pl-4">
                  <ConceptRows concepts={groups.otherItems} {...rows} />
                </ul>
              </li>
            )}
            <ConceptRows concepts={groups.other} {...rows} />
          </ul>
        </div>
        {groups.excluded.length > 0 && (
          <details className="group/excluded">
            <summary className="focus-ring text-muted-foreground flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 border-b text-sm font-medium [&::-webkit-details-marker]:hidden">
              {t("group.excluded")} ({groups.excluded.length})
              <ChevronDown
                aria-hidden
                className="size-4 transition-transform duration-200 group-open/excluded:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <ul>
              <ConceptRows concepts={groups.excluded} {...rows} />
            </ul>
          </details>
        )}
      </div>
    </>
  );
}
