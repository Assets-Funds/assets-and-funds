import {
  EstimateForm,
  type EstimateFormLabels,
  type EstimateType,
  type RowPlace,
} from "@/components/finance/estimate-form";
import {
  LockedEdit,
  type EstimateContext,
} from "@/components/finance/estimate-row";
import type { ProfileValue } from "@/lib/api/generated";
import { prefillValueForm, type DetectedValue } from "@/lib/estimates";

const FREQUENCIES = [
  "weekly",
  "monthly",
  "bimonthly",
  "quarterly",
  "semiannual",
  "annual",
] as const;

function formLabels(
  { t }: EstimateContext,
  empty: boolean,
): EstimateFormLabels {
  const choose = { value: "", label: t("choose") };
  return {
    edit: t(empty ? "add" : "edit"),
    save: t("save"),
    cancel: t("cancel"),
    saved: t("valueSaved"),
    failed: t("saveFailed"),
    rejected: t("saveRejected"),
    fields: {
      kind: t("expenseType"),
      amount: t("amount"),
      frequency: t("frequencyField"),
      basis: t("basisField"),
      treatment: t("treatmentField"),
      remaining_principal: t("principal"),
      principal_as_of: t("principalAsOf"),
      interest_rate: t("interestRatePercent"),
      end_date: t("endDate"),
    },
    errors: {
      kind: t("valueErrors.kind"),
      amount: t("valueErrors.amount"),
      frequency: t("valueErrors.frequency"),
      basis: t("valueErrors.basis"),
      treatment: t("valueErrors.treatment"),
      remaining_principal: t("valueErrors.remaining_principal"),
      principal_as_of: t("valueErrors.principal_as_of"),
      interest_rate: t("valueErrors.interest_rate"),
      end_date: t("valueErrors.end_date"),
    },
    options: {
      kind: [
        choose,
        ...(["subscription", "loan", "bill"] as const).map((value) => ({
          value,
          label: t(`expenseKind.${value}`),
        })),
      ],
      frequency: [
        choose,
        ...FREQUENCIES.map((value) => ({
          value,
          label: t(`frequency.${value}`),
        })),
      ],
      basis: (["gross", "net"] as const).map((value) => ({
        value,
        label: t(`basisOption.${value}`),
      })),
      treatment: (["count", "residual", "ignore"] as const).map((value) => ({
        value,
        label: t(`treatments.${value}`),
      })),
    },
  };
}

/** The buttons of one estimate. In privacy mode, a disabled one that receives no value. */
export function EstimateEditor({
  rowKey,
  name,
  type,
  row,
  detected,
  heading,
  place = null,
  hasMovements = false,
  adds = false,
  ctx,
}: {
  rowKey: string;
  name: string;
  type: EstimateType;
  row: ProfileValue | undefined;
  detected: DetectedValue;
  heading: string;
  place?: RowPlace | null;
  hasMovements?: boolean;
  /** The row has no details yet: saving gives it some, which renders it anew. */
  adds?: boolean;
  ctx: EstimateContext;
}): React.JSX.Element {
  if (ctx.hidden) return <LockedEdit name={name} ctx={ctx} />;
  const { t } = ctx;
  const today = new Date().toISOString().slice(0, 10);
  const values = prefillValueForm(row, detected, ctx.locale, today);
  // the backend can work a suggestion out again from the payments
  const restorable = row?.suggestion || hasMovements;
  return (
    <EstimateForm
      rowKey={rowKey}
      name={name}
      type={type}
      values={values}
      currency={(row?.override ?? row?.suggestion)?.currency ?? "EUR"}
      today={today}
      labels={formLabels(ctx, !values.amount)}
      heading={heading}
      place={place}
      adds={adds}
      restore={
        row?.override
          ? {
              label: t(restorable ? "restore" : "removeManual"),
              done: t(restorable ? "restored" : "manualRemoved"),
              failed: t("restoreFailed"),
            }
          : undefined
      }
    />
  );
}
