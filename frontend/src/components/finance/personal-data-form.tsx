"use client";

import { savePersonal } from "@/app/perfil/actions";
import {
  EditableForm,
  FormField,
  type EditableFormLabels,
} from "@/components/finance/editable-form";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import type { PersonalFormText } from "@/lib/estimates";

const FIELDS = ["age", "province", "city", "deduction_rate"] as const;
type FieldName = (typeof FIELDS)[number];

/** Translated texts of the personal data form. */
export type PersonalFormLabels = EditableFormLabels & {
  /** Name of what is edited. */
  title: string;
  fields: Record<FieldName, string>;
  errors: Record<FieldName, string>;
  rateDescription: string;
};

/** The controls of the personal data form, prefilled and with their errors. */
export function PersonalFields({
  values,
  provinces,
  labels,
  invalid,
  disabled = false,
}: {
  values: PersonalFormText;
  provinces: readonly SelectOption[];
  labels: PersonalFormLabels;
  invalid: ReadonlySet<FieldName>;
  disabled?: boolean;
}): React.JSX.Element {
  const field = (name: FieldName) => ({
    id: `personal-${name}`,
    name,
    label: labels.fields[name],
    error: invalid.has(name) ? labels.errors[name] : undefined,
  });
  return (
    <>
      <FormField {...field("age")}>
        {(control) => (
          <Input
            {...control}
            defaultValue={values.age}
            inputMode="numeric"
            autoComplete="off"
          />
        )}
      </FormField>
      <FormField {...field("province")}>
        {(control) => (
          <Select
            {...control}
            options={provinces}
            defaultValue={values.province}
            disabled={disabled}
            className="w-full"
          />
        )}
      </FormField>
      <FormField {...field("city")}>
        {(control) => (
          <Input
            {...control}
            defaultValue={values.city}
            autoComplete="address-level2"
          />
        )}
      </FormField>
      <FormField
        {...field("deduction_rate")}
        description={labels.rateDescription}
      >
        {(control) => (
          <Input
            {...control}
            defaultValue={values.deduction_rate}
            inputMode="decimal"
            autoComplete="off"
          />
        )}
      </FormField>
    </>
  );
}

/**
 * Age, place of residence and deduction rate, edited in place. Every field is sent: a blank one
 * clears the stored value.
 *
 * @param values - Stored data as the fields show it; the rate is a percentage.
 * @param view - The read-only rows.
 */
export function PersonalDataForm({
  values,
  provinces,
  labels,
  view,
}: {
  values: PersonalFormText;
  provinces: readonly SelectOption[];
  labels: PersonalFormLabels;
  view: React.ReactNode;
}): React.JSX.Element {
  const text = (data: FormData, name: FieldName): string =>
    String(data.get(name) ?? "");
  return (
    <EditableForm
      name={labels.title}
      labels={labels}
      view={view}
      placement="header"
      fields={FIELDS}
      onSave={(data) =>
        savePersonal({
          age: text(data, "age"),
          province: text(data, "province"),
          city: text(data, "city"),
          deduction_rate: text(data, "deduction_rate"),
        })
      }
    >
      {(invalid, saving) => (
        <PersonalFields
          values={values}
          provinces={provinces}
          labels={labels}
          invalid={invalid}
          disabled={saving}
        />
      )}
    </EditableForm>
  );
}
