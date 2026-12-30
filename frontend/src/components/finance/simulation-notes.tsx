"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { SimulationResult } from "@/lib/api/generated";
import { formatMonth, formatPercent, type Locale } from "@/lib/format";
import type { SimulationFormText } from "@/lib/simulation";

type Issue = SimulationResult["issues"][number];

const LINKS = {
  portfolio: "/cartera",
  income: "/perfil#ingresos",
  expense: "/perfil#gastos",
  loans: "/perfil#prestamos",
} as const;

// ways out that are only a sentence, with no screen to link to
type Action = "sync" | "retry" | "map";

// what the user can do about each gap or warning; `aaf sync` does not read the price and rate
// histories of a simulation, which are downloaded on each run
const RECOVERY = {
  "stale-connection": "sync",
  "stale-price": "sync",
  "stale-series": "retry",
  "balance-mismatch": "portfolio",
  "limited-history": null,
  "proxy-used": null,
  "empty-portfolio": "portfolio",
  "non-positive-total": "portfolio",
  "unvalued-item": "portfolio",
  "duplicate-source": "portfolio",
  "missing-source": "map",
  "missing-prices": "retry",
  "missing-fx": "retry",
  "short-series": null,
  "short-common-window": null,
  "missing-income": "income",
  "missing-expense": "expense",
  "unknown-principal": "loans",
  "unknown-interest-rate": "loans",
  "unknown-end-date": "loans",
  "unsupported-currency": "loans",
  "loan-not-modelled": "loans",
  "balance-at-maturity": "loans",
  "payment-below-interest": "loans",
  "unknown-fixed-key": "expense",
} as const satisfies Record<Issue["code"], Action | keyof typeof LINKS | null>;

// each problem once, with its way out; the subject of an issue is never written
function IssueList({
  issues,
}: {
  issues: readonly Issue[];
}): React.JSX.Element {
  const t = useTranslations("simulation.notes");
  const codes = [...new Set(issues.map((issue) => issue.code))];
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
      {codes.map((code) => {
        const recovery = RECOVERY[code];
        return (
          <li key={code}>
            {t(`issues.${code}`)}{" "}
            {recovery === "sync" ||
            recovery === "retry" ||
            recovery === "map" ? (
              t(`recovery.${recovery}`)
            ) : recovery ? (
              <Link
                href={LINKS[recovery]}
                className="text-link focus-ring underline underline-offset-4"
              >
                {t(`recovery.${recovery}`)}
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** What stopped the projection, and what to do about it. */
export function MissingData({
  issues,
}: {
  issues: SimulationResult["issues"];
}): React.JSX.Element {
  const t = useTranslations("simulation.notes");
  const blocking = issues.filter((issue) => issue.blocking);
  return blocking.length ? (
    <IssueList issues={blocking} />
  ) : (
    <p className="text-sm">{t("unknownGap")}</p>
  );
}

/** How many warnings a projection carries; nothing when there are none. */
export function IssueCount({
  issues,
}: {
  issues: SimulationResult["issues"];
}): React.JSX.Element | null {
  const t = useTranslations("simulation.notes");
  const count = new Set(
    issues.filter((i) => !i.blocking).map((issue) => issue.code),
  ).size;
  return count ? <p className="text-sm">{t("count", { count })}</p> : null;
}

/**
 * The assumptions behind a result, its limits and its warnings, closed until wanted.
 *
 * @param run - Text the result was run with, not the one being edited.
 */
export function SimulationNotes({
  result,
  run,
  locale,
}: {
  result: SimulationResult;
  run: SimulationFormText;
  locale: Locale;
}): React.JSX.Element {
  const t = useTranslations("simulation.notes");
  const { coverage, model } = result;
  const warnings = result.issues.filter((issue) => !issue.blocking);
  const month = (date: string): string => formatMonth(date, locale, true);
  return (
    <details>
      <summary className="focus-ring cursor-pointer text-sm underline underline-offset-4">
        {t("summary")}
      </summary>
      <div className="flex flex-col gap-2 pt-2 text-sm">
        <p>{t("inflation", { value: run.inflation })}</p>
        <p>{t("salary", { value: run.salary_growth })}</p>
        {coverage.window_start &&
          coverage.window_end &&
          coverage.window_months !== null && (
            <p>
              {t("window", {
                start: month(coverage.window_start),
                end: month(coverage.window_end),
                months: coverage.window_months,
              })}
            </p>
          )}
        {coverage.uncovered_weight !== null && (
          <p>
            {t("uncovered", {
              share: formatPercent(coverage.uncovered_weight, locale),
            })}
          </p>
        )}
        <p>{t("paths", { paths: model.paths })}</p>
        <p>{t("pastPerformance")}</p>
        {warnings.length > 0 && <IssueList issues={warnings} />}
      </div>
    </details>
  );
}
