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
import { RangeControl } from "@/components/ui/range-control";
import type { SimulationResult, SimulationYear } from "@/lib/api/generated";
import { formatDateTime, maskQuantity, type Locale } from "@/lib/format";
import { pickScenarios, yearLabel, type PriceBasis } from "@/lib/projection";

/** Id of the result's heading, which takes the focus after a run that lost it. */
export const RESULT_HEADING_ID = "simulation-result";

// the blocking gaps the user can fill, with where in Perfil
const PROFILE_GAPS = [
  { code: "missing-income", message: "missingIncome", href: "ingresos" },
  { code: "missing-expense", message: "missingExpense", href: "gastos" },
] as const;

// what stopped the projection
function MissingData({
  issues,
}: {
  issues: SimulationResult["issues"];
}): React.JSX.Element {
  const t = useTranslations("simulation.result");
  const blocking = issues.filter((issue) => issue.blocking);
  const gaps = PROFILE_GAPS.filter((gap) =>
    blocking.some((issue) => issue.code === gap.code),
  );
  const other =
    !gaps.length ||
    blocking.some((issue) => !gaps.some((gap) => gap.code === issue.code));
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
      {gaps.map((gap) => (
        <li key={gap.code}>
          <Link
            href={`/perfil#${gap.href}`}
            className="text-link focus-ring underline underline-offset-4"
          >
            {t(gap.message)}
          </Link>
        </li>
      ))}
      {other && <li>{t("otherIssues")}</li>}
    </ul>
  );
}

const BASES = ["real", "nominal"] as const;

/**
 * The three scenarios of the last year, with that year and the age then.
 *
 * @param final - Last year of the projection.
 * @param basis - Money the figures are read in.
 * @param hidden - Privacy mode: neither the amounts nor the age are written to the page.
 */
export function SimulationScenarios({
  result,
  final,
  basis,
  locale,
  hidden,
}: {
  result: SimulationResult;
  final: SimulationYear;
  basis: PriceBasis;
  locale: Locale;
  hidden: boolean;
}): React.JSX.Element {
  const t = useTranslations("simulation.result");
  const tp = useTranslations("privacy");
  const { low, mid, high } = pickScenarios(final, basis);
  const year = yearLabel(result.as_of, result.horizon);
  const age =
    result.opening_age === null ? null : result.opening_age + result.horizon;
  return (
    <>
      <p className="text-sm">{t(`basis.${basis}.note`, { year })}</p>
      {/* the median goes first, so it leads when the columns stack */}
      <dl className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr] sm:items-end">
        {(
          [
            ["mid", mid, "text-3xl"],
            ["low", low, "text-xl"],
            ["high", high, "text-xl"],
          ] as const
        ).map(([name, value, size]) => (
          <div key={name} className="flex flex-col gap-1">
            <dt className="text-muted-foreground text-sm">{t(name)}</dt>
            <dd className={`font-serif ${size}`}>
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
      <p className="text-muted-foreground text-sm">{t("scenariosNote")}</p>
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
 * @param goalKind - Goal type the run was made with, empty without a goal.
 * @param hidden - Privacy mode: no figure is written to the page.
 */
export function SimulationOutcome({
  result,
  goalKind,
  locale,
  hidden,
}: {
  result: SimulationResult;
  goalKind: string;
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
      className="flex flex-col gap-2 border p-4"
    >
      <h2
        id={RESULT_HEADING_ID}
        tabIndex={-1}
        className="focus-ring font-serif text-xl"
      >
        {final ? t("title", { years: result.horizon }) : t("missingTitle")}
      </h2>
      {final ? (
        <>
          <RangeControl
            label={t("basisLabel")}
            ranges={BASES}
            names={{
              real: t("basis.real.name"),
              nominal: t("basis.nominal.name"),
            }}
            value={basis}
            onChange={setBasis}
          />
          <SimulationScenarios
            result={result}
            final={final}
            basis={basis}
            locale={locale}
            hidden={hidden}
          />
          <ProjectionChart {...series} />
          <ProjectionTable {...series} />
          {result.projection?.goal && (
            <GoalOutcome
              goal={result.projection.goal}
              kind={goalKind}
              asOf={result.as_of}
              basis={basis}
              locale={locale}
              hidden={hidden}
            />
          )}
          {!result.coverage.debt_complete && (
            <p className="text-sm">{t("debtIncomplete")}</p>
          )}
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
