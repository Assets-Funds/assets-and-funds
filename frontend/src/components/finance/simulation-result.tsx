"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Amount } from "@/components/finance/amount";
import type { SimulationResult } from "@/lib/api/generated";
import { formatDate, type Locale } from "@/lib/format";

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

/**
 * The outcome of a run: median wealth at the horizon, or what is missing to compute it.
 *
 * @param hidden - Privacy mode: the figure is never written to the page.
 */
export function SimulationOutcome({
  result,
  locale,
  hidden,
}: {
  result: SimulationResult;
  locale: Locale;
  hidden: boolean;
}): React.JSX.Element {
  const t = useTranslations("simulation.result");
  const tp = useTranslations("privacy");
  const median = result.projection?.years.at(-1)?.p50;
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
        {median ? t("title", { years: result.horizon }) : t("missingTitle")}
      </h2>
      {median ? (
        <>
          <p className="font-serif text-3xl">
            <Amount
              value={median}
              locale={locale}
              hidden={hidden}
              hiddenLabel={tp("amountHidden")}
            />
          </p>
          <p className="text-muted-foreground text-sm">{t("nominal")}</p>
          {!result.coverage.debt_complete && (
            <p className="text-sm">{t("debtIncomplete")}</p>
          )}
        </>
      ) : (
        <MissingData issues={result.issues} />
      )}
      <p className="text-muted-foreground text-xs">
        {t("asOf", { date: formatDate(result.as_of.slice(0, 10), locale) })}
      </p>
    </section>
  );
}
