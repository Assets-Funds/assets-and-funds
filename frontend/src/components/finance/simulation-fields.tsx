"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Masked } from "@/components/finance/amount";
import { FormField } from "@/components/finance/editable-form";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatDate, type Locale, maskMoney } from "@/lib/format";
import {
  goalDateRange,
  type SimulationField,
  type SimulationFormText,
} from "@/lib/simulation";

/** The two rates, which are reset together. */
export const RATE_FIELDS = ["inflation", "salary_growth"] as const;

type FieldsProps = {
  text: Required<SimulationFormText>;
  invalid: ReadonlySet<string>;
  onChange: (field: SimulationField, value: string) => void;
};

// a private value in privacy mode: the input is not rendered, so it is never in the page
function MaskedField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const t = useTranslations("simulation");
  const describedBy = [`${id}-hint`, error && `${id}-error`].filter(Boolean);
  return (
    <div
      id={id}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${id}-label`}
      aria-describedby={describedBy.join(" ")}
      data-invalid-field={error ? true : undefined}
      className="focus-ring flex flex-col gap-2 text-sm"
    >
      <span id={`${id}-label`} className="font-medium">
        {label}
      </span>
      {children}
      <p id={`${id}-hint`} className="text-muted-foreground">
        {t("showToEdit")}
      </p>
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

// a `Select` keeps its own value: Base UI rejects a default that changes after mounting
/** A `Select` for a controlled form: it takes the value only when it mounts. */
export function KeptSelect({
  value,
  ...props
}: Omit<React.ComponentProps<typeof Select>, "defaultValue"> & {
  value: string;
}): React.JSX.Element {
  const [initial] = useState(value);
  // a disabled fieldset disables the button, which `Select` only styles through its own prop
  return (
    <Select
      {...props}
      defaultValue={initial}
      className="disabled:cursor-not-allowed disabled:opacity-50"
    />
  );
}

// the choice between the two ways of reading a figure
function ChoiceField({
  field,
  options,
  text,
  invalid,
  onChange,
}: {
  field: "price_basis" | "home_payment";
  options: readonly string[];
} & FieldsProps): React.JSX.Element {
  const t = useTranslations("simulation");
  const choices = options.map((value) => ({
    value,
    label: t(`${field}.options.${value}`),
  }));
  // fixed at mount: Base UI drops the choice if the placeholder leaves as it is made
  const [unset] = useState(() => !text[field]);
  return (
    <FormField
      id={`simulation-${field}`}
      name={field}
      label={t(`${field}.label`)}
      error={invalid.has(field) ? t(`errors.${field}`) : undefined}
    >
      {(control) => (
        <KeptSelect
          {...control}
          options={
            unset ? [{ value: "", label: t("choose") }, ...choices] : choices
          }
          value={text[field]}
          onChange={(value) => onChange(field, value)}
        />
      )}
    </FormField>
  );
}

/**
 * The fields of the chosen goal. In privacy mode its amount and name are only a mask.
 *
 * @param today - ISO date, which bounds the goal date.
 */
export function GoalFields({
  text,
  locale,
  today,
  privacy,
  invalid,
  onChange,
}: FieldsProps & {
  locale: Locale;
  today: string;
  privacy: boolean;
}): React.JSX.Element {
  const t = useTranslations("simulation");
  const tp = useTranslations("privacy");
  const range = goalDateRange(today, Number(text.horizon));
  const mask = maskMoney("EUR", locale);
  const error = (field: SimulationField): string | undefined =>
    invalid.has(field) ? t(`errors.${field}`) : undefined;
  return (
    <>
      {text.kind === "other" &&
        (privacy ? (
          <MaskedField
            id="simulation-name"
            label={t("name")}
            error={error("name")}
          >
            <Masked filler={mask.filler} label={t("nameHidden")} />
          </MaskedField>
        ) : (
          <FormField
            id="simulation-name"
            name="name"
            label={t("name")}
            error={error("name")}
          >
            {(control) => (
              <Input
                {...control}
                value={text.name}
                maxLength={100}
                onChange={(e) => onChange("name", e.currentTarget.value)}
              />
            )}
          </FormField>
        ))}
      {privacy ? (
        <MaskedField
          id="simulation-amount"
          label={t("amount")}
          error={error("amount")}
        >
          <Masked
            filler={mask.filler}
            symbol={mask.symbol}
            label={tp("amountHidden")}
          />
        </MaskedField>
      ) : (
        <FormField
          id="simulation-amount"
          name="amount"
          label={t("amount")}
          error={error("amount")}
        >
          {(control) => (
            <Input
              {...control}
              inputMode="decimal"
              value={text.amount}
              onChange={(e) => onChange("amount", e.currentTarget.value)}
            />
          )}
        </FormField>
      )}
      <FormField
        id="simulation-target_date"
        name="target_date"
        label={t("targetDate")}
        error={
          invalid.has("target_date")
            ? t("errors.target_date", {
                min: formatDate(range.min, locale),
                max: formatDate(range.max, locale),
              })
            : undefined
        }
      >
        {(control) => (
          <Input
            {...control}
            type="date"
            min={range.min}
            max={range.max}
            value={text.target_date}
            onChange={(e) => onChange("target_date", e.currentTarget.value)}
          />
        )}
      </FormField>
      <ChoiceField
        field="price_basis"
        options={["today", "nominal"]}
        text={text}
        invalid={invalid}
        onChange={onChange}
      />
      {text.kind === "home" && (
        <ChoiceField
          field="home_payment"
          options={["deposit", "full"]}
          text={text}
          invalid={invalid}
          onChange={onChange}
        />
      )}
    </>
  );
}

/** The secondary assumptions, closed until wanted. */
export function Assumptions({
  text,
  invalid,
  onChange,
  open,
  onToggle,
  onReset,
}: FieldsProps & {
  open: boolean;
  onToggle: (open: boolean) => void;
  onReset: () => void;
}): React.JSX.Element {
  const t = useTranslations("simulation");
  return (
    <details
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
      className="border p-3"
    >
      <summary className="hover:text-link focus-ring cursor-pointer text-sm font-medium">
        {t("assumptionsSummary", {
          inflation: text.inflation || "—",
          salary: text.salary_growth || "—",
        })}
      </summary>
      <div className="flex flex-col gap-4 pt-3">
        <p className="text-muted-foreground text-sm">{t("assumptionsNote")}</p>
        {RATE_FIELDS.map((field) => (
          <FormField
            key={field}
            id={`simulation-${field}`}
            name={field}
            label={t(field)}
            error={invalid.has(field) ? t(`errors.${field}`) : undefined}
          >
            {(control) => (
              // no `inputMode="decimal"`: the iOS keypad it opens has no minus sign
              <Input
                {...control}
                value={text[field]}
                onChange={(e) => onChange(field, e.currentTarget.value)}
              />
            )}
          </FormField>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={onReset}
        >
          {t("reset")}
        </Button>
      </div>
    </details>
  );
}
