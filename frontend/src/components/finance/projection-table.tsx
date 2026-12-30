"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Amount, Masked } from "@/components/finance/amount";
import type { ProjectionProps } from "@/components/finance/projection-chart";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatMonth, maskQuantity } from "@/lib/format";
import { pickScenarios, yearLabel } from "@/lib/projection";

/**
 * A table whose sideways scroll the keyboard can reach. `ui/table` wraps itself in a scroller
 * that never takes the focus.
 *
 * @param label - Accessible name of the scroll region.
 * @param caption - Name of the table. It stays outside the scroller, so it wraps on a phone.
 */
export function ScrollableTable({
  label,
  caption,
  children,
}: {
  label: string;
  caption: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const id = useId();
  return (
    <div>
      <p id={id} className="text-muted-foreground my-2 text-sm">
        {caption}
      </p>
      <div
        role="region"
        aria-label={label}
        tabIndex={0}
        className="focus-ring overflow-x-auto"
      >
        <table aria-labelledby={id} className="w-full text-sm">
          {children}
        </table>
      </div>
    </div>
  );
}

/**
 * Every year of the projection, closed until the reader opens it.
 *
 * @param hidden - Privacy mode: neither the amounts nor the ages are written to the page.
 */
export function ProjectionTable({
  years,
  asOf,
  openingAge,
  basis,
  locale,
  hidden,
}: ProjectionProps): React.JSX.Element {
  const t = useTranslations("simulation.table");
  const tc = useTranslations("simulation.chart");
  const tr = useTranslations("simulation.result");
  const tp = useTranslations("privacy");
  return (
    <details>
      <summary className="focus-ring cursor-pointer text-sm underline underline-offset-4">
        {t("show")}
      </summary>
      <ScrollableTable
        label={t("label")}
        // the run starts in the month of the data, so every year ends in that month
        caption={t("caption", {
          basis,
          month: formatMonth(asOf.slice(0, 10), locale),
        })}
      >
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{t("year")}</TableHead>
            {openingAge !== null && (
              <TableHead scope="col" className="text-right">
                {tc("age")}
              </TableHead>
            )}
            {(["low", "mid", "high"] as const).map((key) => (
              <TableHead key={key} scope="col" className="text-right">
                {tr(key)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {years.map((year) => {
            const values = pickScenarios(year, basis);
            return (
              <TableRow key={year.year}>
                <TableHead scope="row">
                  {year.year === 0
                    ? tc("observed")
                    : t("row", {
                        label: yearLabel(asOf, year.year),
                        offset: year.year,
                      })}
                </TableHead>
                {openingAge !== null && (
                  <TableCell className="text-right tabular-nums">
                    {hidden ? (
                      <Masked filler={maskQuantity()} label={tr("ageHidden")} />
                    ) : (
                      openingAge + year.year
                    )}
                  </TableCell>
                )}
                {(["low", "mid", "high"] as const).map((key) => (
                  <TableCell key={key} className="text-right">
                    <Amount
                      value={values[key]}
                      locale={locale}
                      hidden={hidden}
                      hiddenLabel={tp("amountHidden")}
                    />
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </ScrollableTable>
    </details>
  );
}
