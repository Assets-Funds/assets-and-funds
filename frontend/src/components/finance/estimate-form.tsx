"use client";

import { useState } from "react";
import { restoreValue, saveValue } from "@/app/perfil/actions";
import {
  EditableForm,
  FormField,
  SegmentedField,
  type EditableFormLabels,
} from "@/components/finance/editable-form";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import type { ValueFormText } from "@/lib/estimates";

/** An income, a recurring expense or the rest of the spending: each has its own fields. */
export type EstimateType = "income" | "expense" | "other";

type FieldName = keyof ValueFormText;

const FIELDS: Record<EstimateType, readonly FieldName[]> = {
  income: ["amount", "frequency", "basis"],
  expense: [
    "kind",
    "amount",
    "frequency",
    "treatment",
    "remaining_principal",
    "principal_as_of",
    "interest_rate",
    "end_date",
  ],
  other: ["amount", "frequency"],
};

/** Translated texts of an income or expense form. */
export type EstimateFormLabels = EditableFormLabels & {
  fields: Record<FieldName, string>;
  errors: Record<FieldName, string>;
  options: Record<
    "kind" | "frequency" | "basis" | "treatment",
    readonly SelectOption[]
  >;
};

/** Where the row is now; saving something else moves it. */
export type RowPlace = { kind: string; treatment: string; end_date: string };

/** Offered when the user has set a value. */
export type RestoreLabels = { label: string; done: string; failed: string };

/**
 * The form's data as the action takes it. A date left at its default goes with no balance, so it
 * is dropped.
 */
export function readValueText(
  data: FormData,
  kind: string,
  today: string,
): ValueFormText {
  const text = (name: FieldName): string => String(data.get(name) ?? "");
  const principal = text("remaining_principal");
  const asOf = text("principal_as_of");
  return {
    kind: text("kind") || kind,
    amount: text("amount"),
    frequency: text("frequency"),
    basis: text("basis"),
    treatment: text("treatment"),
    remaining_principal: principal,
    principal_as_of: !principal.trim() && asOf === today ? "" : asOf,
    interest_rate: text("interest_rate"),
    end_date: text("end_date"),
  };
}

/** The controls of one estimate; the loan terms show only while its type is a loan. */
export function EstimateFields({
  id,
  type,
  values,
  currency,
  today,
  labels,
  invalid,
  disabled = false,
}: {
  /** Prefix of the control ids, unique in the page. */
  id: string;
  type: EstimateType;
  values: Required<ValueFormText>;
  currency: string;
  today: string;
  labels: EstimateFormLabels;
  invalid: ReadonlySet<FieldName>;
  disabled?: boolean;
}): React.JSX.Element {
  const [kind, setKind] = useState(values.kind);
  const [basis, setBasis] = useState(values.basis);
  const field = (name: FieldName, unit?: string) => ({
    id: `${id}-${name}`,
    name,
    label: unit ? `${labels.fields[name]} (${unit})` : labels.fields[name],
    error: invalid.has(name) ? labels.errors[name] : undefined,
  });
  const choice = (
    name: keyof EstimateFormLabels["options"],
    onChange?: (value: string) => void,
  ) => (
    <FormField {...field(name)}>
      {(control) => (
        <Select
          {...control}
          options={labels.options[name]}
          defaultValue={values[name]}
          onChange={onChange}
          disabled={disabled}
          className="w-full"
        />
      )}
    </FormField>
  );
  const input = (
    name: FieldName,
    props: React.ComponentProps<typeof Input>,
    unit?: string,
  ) => (
    <FormField {...field(name, unit)}>
      {(control) => (
        <Input
          {...control}
          defaultValue={values[name]}
          autoComplete="off"
          {...props}
        />
      )}
    </FormField>
  );
  return (
    <>
      {type === "expense" && choice("kind", setKind)}
      {input("amount", { inputMode: "decimal" }, currency)}
      {choice("frequency")}
      {type === "income" && (
        <SegmentedField
          {...field("basis")}
          options={labels.options.basis}
          value={basis}
          onChange={setBasis}
        />
      )}
      {type === "expense" && choice("treatment")}
      {type === "expense" && kind === "loan" && (
        <>
          {input("remaining_principal", { inputMode: "decimal" }, currency)}
          {input("principal_as_of", { type: "date", max: today })}
          {input("interest_rate", { inputMode: "decimal" })}
          {input("end_date", { type: "date" })}
        </>
      )}
    </>
  );
}

/**
 * One income or expense, corrected in place or restored to its suggestion.
 *
 * @param rowKey - Key of the value in the API.
 * @param heading - Id of the heading that takes the focus when the row may have moved.
 * @param place - `null` when saving always moves the row, such as a candidate.
 * @param adds - Saving renders the row anew, so the heading takes the focus.
 * @param restore - Set only when there is a manual value.
 */
export function EstimateForm({
  rowKey,
  name,
  type,
  values,
  currency,
  today,
  labels,
  heading,
  place,
  adds = false,
  restore,
}: {
  rowKey: string;
  name: string;
  type: EstimateType;
  values: Required<ValueFormText>;
  currency: string;
  today: string;
  labels: EstimateFormLabels;
  heading: string;
  place: RowPlace | null;
  adds?: boolean;
  restore?: RestoreLabels;
}): React.JSX.Element {
  const read = (data: FormData) => readValueText(data, values.kind, today);
  return (
    <EditableForm
      name={name}
      labels={labels}
      view={null}
      fields={FIELDS[type]}
      heading={heading}
      mayMove={(data) => {
        if (adds) return true;
        if (type !== "expense") return false;
        const { kind, treatment, end_date } = read(data);
        return (
          !place ||
          kind !== place.kind ||
          treatment !== place.treatment ||
          // the date field only exists for a loan
          (kind === "loan" && end_date !== place.end_date)
        );
      }}
      restore={restore && { ...restore, run: () => restoreValue(rowKey) }}
      // what has no amount yet is added, not edited
      placement={values.amount ? undefined : "add"}
      onSave={(data) => saveValue(rowKey, read(data))}
    >
      {(invalid, saving) => (
        <EstimateFields
          id={rowKey}
          type={type}
          values={values}
          currency={currency}
          today={today}
          labels={labels}
          invalid={invalid}
          disabled={saving}
        />
      )}
    </EditableForm>
  );
}
