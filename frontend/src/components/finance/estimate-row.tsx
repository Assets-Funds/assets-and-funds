import { ChevronDown } from "lucide-react";
import type { getTranslations } from "next-intl/server";
import { Amount, Masked } from "@/components/finance/amount";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Money } from "@/lib/api/generated";
import { formatDate, maskQuantity, type Locale } from "@/lib/format";

/** What every part of the profile estimates needs to render a figure. */
export type EstimateContext = {
  t: Awaited<ReturnType<typeof getTranslations>>;
  locale: Locale;
  hidden: boolean;
  /** Accessible text of a masked amount. */
  amountHidden: string;
  noData: string;
};

/** A money amount that privacy mode masks, with an optional unit such as "a month". */
export function Figure({
  value,
  unit,
  ctx,
}: {
  value: Money;
  unit?: string;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <span>
      <Amount
        value={value}
        locale={ctx.locale}
        hidden={ctx.hidden}
        hiddenLabel={ctx.amountHidden}
      />
      {unit && <span className="text-muted-foreground text-xs"> {unit}</span>}
    </span>
  );
}

/** A private value that is not money (age, place, rate, date): masked in privacy mode. */
export function Private({
  value,
  ctx,
}: {
  value: string | null;
  ctx: EstimateContext;
}): React.JSX.Element {
  if (value === null)
    return <span className="text-muted-foreground">{ctx.noData}</span>;
  if (ctx.hidden)
    return <Masked filler={maskQuantity()} label={ctx.t("valueHidden")} />;
  return <span className="tabular-nums">{value}</span>;
}

/** Labelled facts, one per line. */
export function Facts({
  items,
}: {
  items: readonly (readonly [string, React.ReactNode])[];
}): React.JSX.Element {
  return (
    <dl className="flex flex-col gap-1">
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The payments behind a figure. Their descriptions stay visible in privacy mode. */
export function Movements({
  items,
  ctx,
}: {
  items: readonly {
    id: string;
    booking_date: string;
    description: string;
    amount: Money;
  }[];
  ctx: EstimateContext;
}): React.JSX.Element | null {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-muted-foreground">{ctx.t("movements")}</p>
      <ul className="divide-y">
        {items.map((m) => (
          <li key={m.id} className="flex justify-between gap-4 py-1">
            <span className="min-w-0 break-words">
              <span className="text-muted-foreground tabular-nums">
                {formatDate(m.booking_date, ctx.locale)}
              </span>{" "}
              {m.description}
            </span>
            <Figure value={m.amount} ctx={ctx} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One estimate: its name, badges and figure, with the evidence behind a disclosure. */
export function EstimateRow({
  name,
  origin,
  flagged = false,
  status,
  figure,
  children,
  actions,
  ctx,
}: {
  name: string;
  /** Who set the figure; `null` when there is none. */
  origin: "inferred" | "manual" | null;
  flagged?: boolean;
  status?: string;
  figure: React.ReactNode;
  /** The details, if the estimate has any. */
  children?: React.ReactNode;
  /** The buttons to correct it, or its open form. */
  actions?: React.ReactNode;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t } = ctx;
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-medium break-words">{name}</span>
          {origin && (
            <Badge variant="outline">
              {t(origin === "manual" ? "manual" : "suggested")}
            </Badge>
          )}
          {flagged && <Badge variant="warning">{t("toReview")}</Badge>}
          {status && <Badge variant="secondary">{status}</Badge>}
        </span>
        <div className="text-right">{figure}</div>
      </div>
      {children && (
        <details className="group">
          <summary className="text-muted-foreground hover:text-foreground flex w-fit cursor-pointer list-none items-center gap-1 text-xs [&::-webkit-details-marker]:hidden">
            <ChevronDown
              aria-hidden
              className="size-4 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
            />
            {t("details")}
            <span className="sr-only">: {name}</span>
          </summary>
          <div className="bg-muted/30 mt-2 flex flex-col gap-3 p-3">
            {children}
          </div>
        </details>
      )}
      {actions}
    </li>
  );
}

/**
 * The disabled "Edit" of privacy mode: it takes no value, so none reaches the browser. Its section
 * says why once, which the button takes as its description.
 *
 * @param heading - Id of the heading of its section.
 */
export function LockedEdit({
  heading,
  name,
  ctx,
}: {
  heading: string;
  name: string;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="self-start"
      disabled
      aria-describedby={`${heading}-locked`}
    >
      {ctx.t("edit")}
      <span className="sr-only">: {name}</span>
    </Button>
  );
}
