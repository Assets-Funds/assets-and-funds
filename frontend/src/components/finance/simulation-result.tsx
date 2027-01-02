"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Amount, Masked } from "@/components/finance/amount";
import { GoalOutcome } from "@/components/finance/goal-outcome";
import {
  ProjectionChart,
  type ProjectionProps,
} from "@/components/finance/projection-chart";
import { ProjectionTable } from "@/components/finance/projection-table";
import {
  IssueCount,
  MissingData,
  SimulationNotes,
} from "@/components/finance/simulation-notes";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SimulationResult, SimulationYear } from "@/lib/api/generated";
import {
  formatDateTime,
  formatMonth,
  maskQuantity,
  type Locale,
} from "@/lib/format";
import {
  pickScenarios,
  yearEndMonth,
  yearLabel,
  type PriceBasis,
} from "@/lib/projection";
import type { SimulationFormText } from "@/lib/simulation";

/** Id of the result's heading, which takes the focus after a run that lost it. */
export const RESULT_HEADING_ID = "simulation-result";

const BASES = ["real", "nominal"] as const;

/**
 * The three scenarios of the last year, with that year and the age then.
 *
 * @param final - Last year of the projection.
 * @param basis - Money the figures are read in.
 * @param hidden - Privacy mode: neither the amounts nor the age are written to the page.
 * @param excludesGoal - Says that the figures leave the goal purchase out.
 */
export function SimulationScenarios({
  result,
  final,
  basis,
  locale,
  hidden,
  excludesGoal = false,
}: {
  result: SimulationResult;
  final: SimulationYear;
  basis: PriceBasis;
  locale: Locale;
  hidden: boolean;
  excludesGoal?: boolean;
}): React.JSX.Element {
  const t = useTranslations("simulation.result");
  const tp = useTranslations("privacy");
  const { low, mid, high } = pickScenarios(final, basis);
  const year = yearLabel(result.as_of, result.horizon);
  const age =
    result.opening_age === null ? null : result.opening_age + result.horizon;
  return (
    <>
      {/* the median goes first, so it leads when the columns stack */}
      <dl className="border-foreground grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-[1.5fr_1fr_1fr] sm:items-end">
        {(
          [
            [
              "mid",
              mid,
              "col-span-2 sm:col-span-1",
              "text-[40px] lg:text-[44px]",
            ],
            ["low", low, "", "text-[22px]"],
            ["high", high, "", "text-[22px]"],
          ] as const
        ).map(([name, value, cell, size]) => (
          <div key={name} className={`flex min-w-0 flex-col gap-1 ${cell}`}>
            <dt className="text-muted-foreground text-[13px]">{t(name)}</dt>
            <dd className={`font-serif leading-tight ${size}`}>
              <Amount
                value={value}
                locale={locale}
                hidden={hidden}
                hiddenLabel={tp("amountHidden")}
              />
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground -mt-2 text-xs leading-relaxed">
        {t("scenariosNote")}
      </p>
      {excludesGoal && <p className="text-sm">{t("withoutGoal")}</p>}
      <p className="text-sm">
        {age === null ? (
          <Link
            href="/perfil#datos-personales"
            className="text-link focus-ring underline underline-offset-4"
          >
            {t("addAge")}
          </Link>
        ) : (
          <>
            {t("ageThen", { year })}{" "}
            {hidden ? (
              <Masked filler={maskQuantity()} label={t("ageHidden")} />
            ) : (
              <span className="tabular-nums">{t("ageValue", { age })}</span>
            )}
          </>
        )}
      </p>
    </>
  );
}

/**
 * The outcome of a run: the wealth scenarios at the horizon, or what is missing to compute them.
 *
 * @param run - Text the result was run with.
 * @param hidden - Privacy mode: no figure is written to the page.
 */
export function SimulationOutcome({
  result,
  run,
  locale,
  hidden,
}: {
  result: SimulationResult;
  run: SimulationFormText;
  locale: Locale;
  hidden: boolean;
}): React.JSX.Element {
  const t = useTranslations("simulation.result");
  const [basis, setBasis] = useState<PriceBasis>("real");
  const final = result.projection?.years.at(-1);
  const series: ProjectionProps = {
    years: result.projection?.years ?? [],
    asOf: result.as_of,
    openingAge: result.opening_age,
    basis,
    locale,
    hidden,
  };
  return (
    <section
      aria-labelledby={RESULT_HEADING_ID}
      className="flex flex-col gap-5 lg:gap-6"
    >
      <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-6">
        <div className="flex min-w-0 flex-col gap-1">
          <h2
            id={RESULT_HEADING_ID}
            tabIndex={-1}
            className="focus-ring font-serif text-[26px] leading-tight font-medium text-balance"
          >
            {final ? t("title", { years: result.horizon }) : t("missingTitle")}
          </h2>
          {final && (
            <p className="text-muted-foreground text-sm">
              {t(`basis.${basis}.note`, {
                month: formatMonth(
                  yearEndMonth(result.as_of, result.horizon),
                  locale,
                  true,
                ),
              })}
            </p>
          )}
        </div>
        {final && (
          <div className="w-fit max-w-full">
            <SegmentedControl
              id="simulation-basis"
              size="sm"
              label={t("basisLabel")}
              options={BASES.map((value) => ({
                value,
                label: t(`basis.${value}.name`),
              }))}
              value={basis}
              onChange={setBasis}
            />
          </div>
        )}
      </header>
      {final ? (
        <>
          <SimulationScenarios
            result={result}
            final={final}
            basis={basis}
            locale={locale}
            hidden={hidden}
            excludesGoal={
              Boolean(result.projection?.goal) && run.kind !== "savings"
            }
          />
          <IssueCount issues={result.issues} />
          {!result.coverage.debt_complete && (
            <p className="text-sm">{t("debtIncomplete")}</p>
          )}
          <ProjectionChart
            {...series}
            goalMonth={result.projection?.goal?.month}
          />
          {result.projection?.goal && (
            <GoalOutcome
              goal={result.projection.goal}
              kind={run.kind ?? ""}
              homePayment={run.home_payment}
              asOf={result.as_of}
              basis={basis}
              locale={locale}
              hidden={hidden}
            />
          )}
          <ProjectionTable {...series} />
          <SimulationNotes result={result} run={run} locale={locale} />
        </>
      ) : (
        <MissingData issues={result.issues} />
      )}
      <p className="text-muted-foreground text-xs">
        {t("asOf", { date: formatDateTime(result.as_of, locale) })}
      </p>
    </section>
  );
}
