import { ChevronDown, Pencil } from "lucide-react";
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

/**
 * A money amount that privacy mode masks, with an optional unit such as "a month".
 *
 * @param stacked - Writes the unit under the amount, as the rows do.
 */
export function Figure({
  value,
  unit,
  stacked = false,
  ctx,
}: {
  value: Money;
  unit?: string;
  stacked?: boolean;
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
      {unit && (
        <span
          className={`text-muted-foreground text-xs ${stacked ? "block" : ""}`}
        >
          {" "}
          {unit}
        </span>
      )}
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
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-x-4 gap-y-2">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-muted-foreground text-xs">{label}</dt>
          <dd className="font-medium break-words">{value}</dd>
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

const AREAS = "grid items-center gap-x-3 [grid-template-areas:'t_a_c'_'m_a_c']";

/**
 * One estimate: its name, origin, figure and frequency, with the details and the buttons behind a
 * disclosure, closed until wanted. A row without details shows its buttons beside it.
 */
export function EstimateRow({
  rowKey,
  name,
  origin,
  review = false,
  notes = [],
  figure,
  children,
  actions,
  ctx,
}: {
  /** Key of the value in the API; the row is `#row-{key}`. */
  rowKey: string;
  name: string;
  /** Who set the figure; `null` when there is none. */
  origin: "inferred" | "manual" | null;
  review?: boolean;
  /** What else the second line says. */
  notes?: readonly string[];
  /** `null` when there is none, which the row says under its name. */
  figure: React.ReactNode;
  /** The details, if the estimate has any. */
  children?: React.ReactNode;
  /** The buttons to correct it, or its open form. */
  actions?: React.ReactNode;
  ctx: EstimateContext;
}): React.JSX.Element {
  const { t } = ctx;
  const meta = [
    origin === "inferred" ? t("suggested") : null,
    figure === null ? ctx.noData : null,
    ...notes,
  ]
    .filter(Boolean)
    .join(" · ");
  const head = (
    <>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [grid-area:t]">
        <span className="text-[15px] font-medium break-words">{name}</span>
        {origin === "manual" && <Badge variant="outline">{t("manual")}</Badge>}
        {review && <Badge variant="warning">{t("toReview")}</Badge>}
      </span>
      <span className="text-muted-foreground text-xs break-words [grid-area:m]">
        {meta}
      </span>
      {figure !== null && (
        <span className="text-right text-[15px] [grid-area:a]">{figure}</span>
      )}
    </>
  );
  const id = `row-${rowKey}`;
  if (!children)
    return (
      <li
        id={id}
        className="flex scroll-mt-20 flex-wrap items-center gap-x-3 border-b py-2.5 [&>form]:w-full [&>form]:pt-3"
      >
        <div className={`${AREAS} min-w-0 flex-1 grid-cols-[1fr_auto]`}>
          {head}
        </div>
        {actions}
      </li>
    );
  return (
    <li id={id} className="scroll-mt-20 border-b">
      <details className="group/row">
        <summary
          className={`${AREAS} focus-ring min-h-11 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_1rem] py-2.5 [&::-webkit-details-marker]:hidden`}
        >
          {head}
          <ChevronDown
            aria-hidden
            className="text-muted-foreground size-4 transition-transform duration-200 [grid-area:c] group-open/row:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="flex flex-col gap-3 pt-1 pb-4">
          {children}
          {actions}
        </div>
      </details>
    </li>
  );
}

/**
 * The disabled "Edit" of privacy mode: it takes no value, so none reaches the browser. The page
 * says why once, in `#edit-locked`, which the button takes as its description.
 */
export function LockedEdit({
  name,
  inHeader = false,
  ctx,
}: {
  name: string;
  /** With a pencil, at the top right of the positioned section. */
  inHeader?: boolean;
  ctx: EstimateContext;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={inHeader ? "absolute top-0 right-0" : "self-start"}
      disabled
      aria-describedby="edit-locked"
    >
      {inHeader && <Pencil aria-hidden />}
      {ctx.t("edit")}
      <span className="sr-only">: {name}</span>
    </Button>
  );
}
