"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveValue } from "@/app/perfil/actions";
import { Button } from "@/components/ui/button";
import { FieldTitle } from "@/components/ui/field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { toast } from "@/components/ui/toast";
import {
  treatmentText,
  type Treatment,
  type ValueFormText,
} from "@/lib/estimates";

/** Translated texts of a {@link CandidateTreatment}. */
export type CandidateTreatmentLabels = {
  field: string;
  options: Record<Treatment, string>;
  save: string;
  /** Toast after saving. */
  saved: string;
  failed: string;
  rejected: string;
  /** The type, amount or frequency is missing. */
  incomplete: string;
};

const TREATMENTS = ["count", "residual", "ignore"] as const;

/**
 * How a candidate counts, chosen and saved in its row. It starts in the other spending, where a
 * candidate already is.
 *
 * @param rowKey - Key of the value in the API.
 * @param values - What is saved with the choice; `null` in privacy mode, which disables it all.
 * @param heading - Id of the heading that takes the focus, as the row moves when saved.
 * @param labels - Translated texts.
 */
export function CandidateTreatment({
  rowKey,
  values,
  heading,
  labels,
}: {
  rowKey: string;
  values: Required<ValueFormText> | null;
  heading: string;
  labels: CandidateTreatmentLabels;
}): React.JSX.Element {
  const [treatment, setTreatment] = useState<Treatment>("residual");
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const alert = useRef<HTMLParagraphElement>(null);
  const id = `treatment-${rowKey}`;
  const locked = values ? undefined : "edit-locked";

  // after rendering: the alert only exists once there is an error
  useEffect(() => {
    if (error && !saving) alert.current?.focus();
  }, [error, saving]);

  function save(): void {
    const text = values && treatmentText(values, treatment);
    if (!text) return setError(labels.incomplete);
    setError(null);
    startSaving(async () => {
      let status: "ok" | "invalid" | "failed";
      try {
        status = (await saveValue(rowKey, text)).status;
      } catch (failure) {
        unstable_rethrow(failure); // the redirect to the sign-in page
        status = "failed";
      }
      if (status !== "ok")
        return setError(status === "failed" ? labels.failed : labels.rejected);
      // at once: the row moves, so it is unmounted and runs no more effects
      document.getElementById(heading)?.focus();
      toast.add({ type: "success", title: labels.saved });
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {/* not a <label>: a group has no single control for it to point to */}
      <FieldTitle id={`${id}-label`}>{labels.field}</FieldTitle>
      <SegmentedControl
        id={id}
        labelledBy={`${id}-label`}
        describedBy={locked}
        options={TREATMENTS.map((value) => ({
          value,
          label: labels.options[value],
        }))}
        value={treatment}
        onChange={(value) => {
          setTreatment(value);
          setError(null);
        }}
        size="sm"
        disabled={!values || saving}
      />
      <Button
        type="button"
        size="sm"
        className="self-start"
        disabled={!values || saving}
        aria-describedby={locked}
        onClick={save}
      >
        {labels.save}
      </Button>
      {error && (
        <p
          ref={alert}
          role="alert"
          tabIndex={-1}
          className="text-destructive focus-ring border p-3 text-sm"
        >
          {error}
        </p>
      )}
    </div>
  );
}
