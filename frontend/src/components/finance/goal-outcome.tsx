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
  const years = { without: goal.baseline_available.at(-1), with: final };
  const figure = (label: string, value: React.ReactNode): React.JSX.Element => (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="mt-0.5 text-[15px] font-medium">{value}</dd>
    </div>
  );
  return (
    <div className="border-foreground flex flex-col gap-3 border-t pt-4">
      <h3 className="font-serif text-xl font-medium">{t("title")}</h3>
      <p className="font-serif text-[19px] leading-snug">
        {t.rich("success", {
          share: formatPercent(goal.success_share, locale),
          b: (chunks) => <strong className="font-semibold">{chunks}</strong>,
        })}
      </p>
      {/* the sentence above says it: the bar only draws it */}
      <div aria-hidden className="bg-border h-1.5">
        <div
          className="h-full bg-(--chart-1)"
          style={{ width: `calc(${goal.success_share} * 100%)` }}
        />
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-4 gap-y-3">
        {figure(t("month"), month)}
        {figure(t(priceLabel), amount(goal.price))}
        {goal.median_shortfall !== null &&
          figure(t("shortfall"), amount(goal.median_shortfall))}
      </dl>
      {goal.median_shortfall === null && (
        <p className="text-sm">{t("alwaysReached")}</p>
      )}
      <p className="text-muted-foreground text-xs leading-relaxed">
        {t("unit", { month })}
        {kind !== "savings" && ` ${t("purchase")}`}
      </p>
      {kind === "savings" ? (
        <p className="text-sm">{t("savings")}</p>
      ) : (
        <>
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
                {(["without", "with"] as const).map((name) => (
                  <TableHead
                    key={name}
                    scope="col"
                    className="text-right whitespace-normal"
                  >
                    {t(name)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(["low", "mid", "high"] as const).map((key) => (
                <TableRow key={key}>
                  <TableHead scope="row" className="whitespace-normal">
                    {tr(key)}
                  </TableHead>
                  {(["without", "with"] as const).map((name) => {
                    const year = years[name];
                    return (
                      <TableCell key={name} className="text-right">
                        {year && amount(pickScenarios(year, basis)[key])}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </ScrollableTable>
        </>
      )}
    </div>
  );
}
