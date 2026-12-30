import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PersonalFields, type PersonalFormLabels } from "./personal-data-form";

vi.mock("@/app/perfil/actions", () => ({ savePersonal: vi.fn() }));

const fields = {
  age: "Age",
  province: "Province",
  city: "City",
  deduction_rate: "Deduction rate (%)",
};
const labels: PersonalFormLabels = {
  title: "Personal data",
  edit: "Edit",
  save: "Save",
  cancel: "Cancel",
  saved: "Saved",
  failed: "Failed",
  rejected: "Rejected",
  rateDescription: "Leave it blank",
  fields,
  errors: {
    age: "Age error",
    province: "Province error",
    city: "City error",
    deduction_rate: "Rate error",
  },
};

const render = (invalid: (keyof typeof fields)[] = []): string =>
  renderToStaticMarkup(
    <PersonalFields
      values={{
        age: "34",
        province: "28",
        city: "Madrid",
        deduction_rate: "21,5",
      }}
      provinces={[{ value: "28", label: "Madrid" }]}
      labels={labels}
      invalid={new Set(invalid)}
    />,
  );
const tag = (html: string, id: string): string =>
  html.match(new RegExp(`<(input|button)[^>]* id="${id}"[^>]*>`))?.[0] ?? "";

describe("personal data fields", () => {
  it("links every label with its control, prefilled", () => {
    const html = render();

    for (const [name, label] of Object.entries(fields)) {
      expect(html).toContain(`for="personal-${name}">${label}</label>`);
      expect(tag(html, `personal-${name}`)).not.toBe("");
    }
    expect(tag(html, "personal-deduction_rate")).toContain('value="21,5"');
    expect(html).not.toContain('aria-invalid="');
  });

  it("links the description with its control", () => {
    const html = render();

    expect(tag(html, "personal-deduction_rate")).toContain(
      'aria-describedby="personal-deduction_rate-description"',
    );
    expect(html).toContain('id="personal-deduction_rate-description"');
  });

  it("links each error with its invalid control", () => {
    const html = render(["province", "deduction_rate"]);

    expect(tag(html, "personal-province")).toContain('aria-invalid="true"');
    expect(tag(html, "personal-province")).toContain(
      'aria-describedby="personal-province-error"',
    );
    expect(tag(html, "personal-deduction_rate")).toContain(
      "personal-deduction_rate-description personal-deduction_rate-error",
    );
    expect(html).toContain('id="personal-province-error"');
    expect(tag(html, "personal-age")).not.toContain('aria-invalid="');
  });
});
