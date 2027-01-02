import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ValueFormText } from "@/lib/estimates";
import {
  CandidateTreatment,
  type CandidateTreatmentLabels,
} from "./candidate-treatment";

vi.mock("@/app/perfil/actions", () => ({ saveValue: vi.fn() }));

const labels: CandidateTreatmentLabels = {
  field: "How it counts",
  options: {
    count: "Recurring",
    residual: "In other spending",
    ignore: "Not counted",
  },
  save: "Save",
  saved: "Saved",
  failed: "Failed",
  rejected: "Rejected",
  incomplete: "Incomplete",
};

const values: Required<ValueFormText> = {
  kind: "",
  amount: "24,5",
  frequency: "monthly",
  basis: "",
  treatment: "count",
  remaining_principal: "",
  principal_as_of: "2027-01-02",
  interest_rate: "",
  end_date: "",
};

const render = (given: Required<ValueFormText> | null): string =>
  renderToStaticMarkup(
    <CandidateTreatment
      rowKey="shop"
      values={given}
      heading="gastos-title"
      labels={labels}
    />,
  );

const controls = (html: string): string[] =>
  [...html.matchAll(/<(input|button)[^>]*>/g)].map((m) => m[0]);

describe("CandidateTreatment", () => {
  it("CandidateTreatment_start_checksTheOtherSpending", () => {
    const checked = controls(render(values)).filter((c) =>
      c.includes('checked=""'),
    );

    expect(checked).toHaveLength(1);
    expect(checked[0]).toContain('value="residual"');
  });

  it("CandidateTreatment_privacy_disablesEveryControlWithTheReason", () => {
    const html = render(null);

    expect(controls(html)).toHaveLength(4);
    for (const control of controls(html))
      expect(control).toContain('disabled=""');
    expect(html.match(/aria-describedby="edit-locked"/g)).toHaveLength(2);
    expect(html).not.toContain("24,5");
  });
});
