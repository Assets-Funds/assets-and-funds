"use client";

import { useTranslations } from "next-intl";
import { Amount } from "@/components/finance/amount";
import { ScrollableTable } from "@/components/finance/projection-table";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Money, SimulationGoalOutcome } from "@/lib/api/generated";
import { formatMonth, formatPercent, type Locale } from "@/lib/format";
import { pickScenarios, yearEndMonth, type PriceBasis } from "@/lib/projection";

/**
 * Whether the goal is reached, and the money available with and without it at the horizon.
 *
 * @param goal - Outcome the backend computed; its price and shortfall are nominal.
 * @param kind - Goal type the run was made with; saving does not spend, so it has no comparison.
 * @param homePayment - What the amount of a home goal was: `deposit` or `full`.
 * @param basis - Money of the comparison only.
 * @param hidden - Privacy mode: no amount is written to the page.
 */
export function GoalOutcome({
  goal,
  kind,
  homePayment,
  asOf,
  basis,
  locale,
  hidden,
}: {
  goal: SimulationGoalOutcome;
  kind: string;
  homePayment?: string;
  asOf: string;
  basis: PriceBasis;
  locale: Locale;
  hidden: boolean;
}): React.JSX.Element {
  const t = useTranslations("simulation.goal");
  const tr = useTranslations("simulation.result");
  const tp = useTranslations("privacy");
  const month = formatMonth(goal.month, locale, true);
  const amount = (value: Money): React.JSX.Element => (
    <Amount
      value={value}
      locale={locale}
      hidden={hidden}
      hiddenLabel={tp("amountHidden")}
    />
  );
  const final = goal.available.at(-1);
  // the form keeps the home choice after another kind is picked, so both are read
  const priceLabel =
    kind === "savings"
      ? "amount"
      : kind === "home" && homePayment === "deposit"
        ? "deposit"
        : "price";
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <h3 className="font-serif text-lg">{t("title")}</h3>
      <p>
        {t("success", { share: formatPercent(goal.success_share, locale) })}
      </p>
      <p className="text-sm">{t("month", { month })}</p>
      <p className="text-sm">
        {t.rich(priceLabel, { month, amount: () => amount(goal.price) })}
      </p>
      <p className="text-sm">
        {goal.median_shortfall === null
          ? t("alwaysReached")
          : t.rich("shortfall", {
              month,
              amount: () => amount(goal.median_shortfall!),
            })}
      </p>
      {kind === "savings" ? (
        <p className="text-sm">{t("savings")}</p>
      ) : (
        <>
          <p className="text-sm">{t("purchase")}</p>
          <ScrollableTable
            label={t("tableLabel")}
            caption={t("caption", {
              basis,
              month: formatMonth(
                yearEndMonth(asOf, final?.year ?? 0),
                locale,
                true,
              ),
            })}
          >
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{t("scenario")}</TableHead>
                {(["low", "mid", "high"] as const).map((key) => (
                  <TableHead key={key} scope="col" className="text-right">
                    {tr(key)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(
                [
                  ["without", goal.baseline_available.at(-1)],
                  ["with", final],
                ] as const
              ).map(([name, year]) => {
                if (!year) return null;
                const values = pickScenarios(year, basis);
                return (
                  <TableRow key={name}>
                    <TableHead scope="row">{t(name)}</TableHead>
                    {(["low", "mid", "high"] as const).map((key) => (
                      <TableCell key={key} className="text-right">
                        {amount(values[key])}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </ScrollableTable>
        </>
      )}
    </div>
  );
}
