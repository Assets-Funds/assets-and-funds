"use client";

import { Pencil, Plus } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/app/perfil/actions";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import {
  SegmentedControl,
  type SegmentedControlProps,
} from "@/components/ui/segmented-control";
import { toast } from "@/components/ui/toast";

/** Translated texts of an {@link EditableForm}. */
export type EditableFormLabels = {
  edit: string;
  save: string;
  cancel: string;
  /** Toast after saving. */
  saved: string;
  /** The call failed: says that saving again is safe. */
  failed: string;
  /** The data was rejected for something no shown field can fix. */
  rejected: string;
};

/** A button that drops what the user set, next to "Edit". */
export type RestoreAction = {
  label: string;
  /** Toast after it. */
  done: string;
  /** The call failed: says that trying again is safe. */
  failed: string;
  run: () => Promise<ActionResult<string>>;
};

/** Attributes that tie a control to its label, description and error. */
export type FieldControl = {
  id: string;
  name: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
};

/** A labelled control with its optional description and error, linked for screen readers. */
export function FormField({
  id,
  name,
  label,
  description,
  error,
  children,
}: {
  id: string;
  name: string;
  label: string;
  description?: string;
  error?: string;
  children: (control: FieldControl) => React.ReactNode;
}): React.JSX.Element {
  const describedBy = [
    description && `${id}-description`,
    error && `${id}-error`,
  ].filter(Boolean);
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children({
        id,
        name,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy.join(" ") || undefined,
      })}
      {description && (
        <FieldDescription id={`${id}-description`}>
          {description}
        </FieldDescription>
      )}
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}

/** A {@link SegmentedControl} under its visible label, with its error. */
export function SegmentedField<V extends string>({
  id,
  name,
  label,
  options,
  value,
  onChange,
  error,
}: Pick<
  SegmentedControlProps<V>,
  "id" | "name" | "options" | "value" | "onChange"
> & { label: string; error?: string }): React.JSX.Element {
  return (
    <Field data-invalid={error ? true : undefined}>
      {/* not a <label>: a group has no single control for it to point to */}
      <FieldTitle id={`${id}-label`}>{label}</FieldTitle>
      <SegmentedControl
        id={id}
        name={name}
        labelledBy={`${id}-label`}
        options={options}
        value={value}
        onChange={onChange}
        invalid={Boolean(error)}
        describedBy={error ? `${id}-error` : undefined}
      />
      {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </Field>
  );
}

type Focus = "first" | "error" | "edit";

/**
 * Read-only rows that an "Edit" button swaps for an inline form. A failed save keeps what was
 * typed and focuses the first invalid field, or the alert; saving or cancelling returns the focus
 * to "Edit", unless the row may have moved.
 *
 * @param name - What is edited, to tell the buttons and forms apart.
 * @param view - Rows shown while the form is closed.
 * @param fields - Names of the controls in the form; an error elsewhere goes to the alert.
 * @param onSave - Receives the form's data; usually calls a server action.
 * @param children - The controls, given the invalid fields and whether it is saving.
 * @param restore - Offered while the form is closed. It always moves the focus to `heading`.
 * @param heading - Id of a focusable heading that outlives the row.
 * @param mayMove - Whether saving this data may move the row elsewhere.
 * @param placement - `header` puts "Edit", with a pencil, at the top right of the positioned
 * section; `add` makes it a quiet link with a plus, for what has no value yet.
 */
export function EditableForm<Name extends string>({
  name,
  labels,
  view,
  fields,
  onSave,
  children,
  restore,
  heading,
  mayMove,
  placement,
}: {
  name: string;
  labels: EditableFormLabels;
  view: React.ReactNode;
  fields: readonly Name[];
  onSave: (data: FormData) => Promise<ActionResult<string>>;
  children: (invalid: ReadonlySet<Name>, saving: boolean) => React.ReactNode;
  restore?: RestoreAction;
  heading?: string;
  mayMove?: (data: FormData) => boolean;
  placement?: "header" | "add";
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<ActionResult<string> | null>(null);
  const [failure, setFailure] = useState(labels.failed);
  const [saving, startSaving] = useTransition();
  const focus = useRef<Focus | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);

  const rejected = outcome?.status === "invalid" ? outcome.fields : [];
  const invalid = new Set(fields.filter((f) => rejected.includes(f)));
  const unfixable = rejected.some(
    (f) => !(fields as readonly string[]).includes(f),
  );
  const message =
    outcome?.status === "failed" ? failure : unfixable ? labels.rejected : null;

  // after rendering: the target only exists, and is enabled, once saving ends
  useEffect(() => {
    if (saving || !focus.current) return;
    const target = {
      edit: () => edit.current,
      first: () =>
        form.current?.querySelector<HTMLElement>(
          "input:not([aria-hidden]), [role=combobox]",
        ),
      error: () =>
        form.current?.querySelector<HTMLElement>("[aria-invalid=true]") ??
        alert.current,
    }[focus.current]();
    focus.current = null;
    target?.focus();
  });

  const toggle = (next: boolean): void => {
    focus.current = next ? "first" : "edit";
    setOutcome(null);
    setOpen(next);
  };

  const run = (
    call: () => Promise<ActionResult<string>>,
    done: { toast: string; failed: string; focusOn?: string },
  ): void => {
    setOutcome(null);
    setFailure(done.failed);
    startSaving(async () => {
      let result: ActionResult<string>;
      try {
        result = await call();
      } catch (error) {
        unstable_rethrow(error); // the redirect to the sign-in page
        result = { status: "failed" };
      }
      if (result.status !== "ok") {
        focus.current = "error";
        setOutcome(result);
        return;
      }
      toggle(false);
      // at once: a row that moved is unmounted and runs no more effects
      const target = done.focusOn && document.getElementById(done.focusOn);
      if (target) {
        focus.current = null;
        target.focus();
      }
      toast.add({ type: "success", title: done.toast });
    });
  };

  // not a form action: React would reset the fields after a failure
  const submit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    run(() => onSave(data), {
      toast: labels.saved,
      failed: labels.failed,
      focusOn: mayMove?.(data) ? heading : undefined,
    });
  };

  const alertBox = message && (
    <p
      ref={alert}
      role="alert"
      tabIndex={-1}
      className="text-destructive focus-ring border p-3 text-sm"
    >
      {message}
    </p>
  );

  const editButton = (
    <Button
      ref={edit}
      type="button"
      variant={placement === "add" ? "link" : "outline"}
      size="sm"
      className={
        placement === "header"
          ? "absolute top-0 right-0"
          : placement === "add"
            ? "px-0 underline"
            : undefined
      }
      disabled={saving}
      onClick={() => toggle(true)}
    >
      {placement === "header" && <Pencil aria-hidden />}
      {placement === "add" && <Plus aria-hidden />}
      {labels.edit}
      <span className="sr-only">: {name}</span>
    </Button>
  );

  if (!open)
    return (
      <div className="flex flex-col gap-3">
        {/* first in the order too, as it is read in the header */}
        {placement === "header" && editButton}
        {view}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {placement !== "header" && editButton}
          {restore && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() =>
                run(restore.run, {
                  toast: restore.done,
                  failed: restore.failed,
                  focusOn: heading,
                })
              }
            >
              {restore.label}
              <span className="sr-only">: {name}</span>
            </Button>
          )}
        </div>
        {alertBox}
      </div>
    );

  return (
    <form ref={form} noValidate aria-label={name} onSubmit={submit}>
      <fieldset disabled={saving} aria-busy={saving}>
        <FieldGroup>
          {alertBox}
          {children(invalid, saving)}
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{labels.save}</Button>
            <Button type="button" variant="ghost" onClick={() => toggle(false)}>
              {labels.cancel}
            </Button>
          </div>
        </FieldGroup>
      </fieldset>
    </form>
  );
}
