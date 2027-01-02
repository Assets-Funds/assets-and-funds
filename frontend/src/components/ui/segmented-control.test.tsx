import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SegmentedField } from "@/components/finance/editable-form";
import { SegmentedControl } from "./segmented-control";

const OPTIONS = [
  { value: "gross", label: "Bruto" },
  { value: "net", label: "Neto" },
] as const;

type Extra = { value?: "gross" | "net" | ""; disabled?: boolean };

function render({ value = "net", disabled }: Extra = {}): string {
  return renderToStaticMarkup(
    <SegmentedControl
      id="basis"
      label="Importe"
      options={OPTIONS}
      value={value}
      disabled={disabled}
      onChange={() => {}}
    />,
  );
}

const radios = (html: string): string[] => html.match(/<input [^>]*>/g) ?? [];

describe("SegmentedControl", () => {
  it("group_has_the_radiogroup_role_and_its_name", () => {
    const html = render();

    expect(html).toMatch(
      /<div id="basis" role="radiogroup" aria-label="Importe"/,
    );
    expect(radios(html)).toHaveLength(2);
  });

  it("only_the_radio_of_the_value_is_checked", () => {
    const [gross, net] = radios(render());

    expect(gross).not.toContain('checked=""');
    expect(net).toContain('checked=""');
  });

  it("empty_value_checks_nothing", () => {
    expect(render({ value: "" })).not.toContain('checked=""');
  });

  it("disabled_disables_every_radio", () => {
    for (const radio of radios(render({ disabled: true })))
      expect(radio).toContain('disabled=""');
  });

  it("radios_without_a_name_share_one_of_their_own", () => {
    const names = radios(render()).map((r) => r.match(/name="([^"]+)"/)?.[1]);

    expect(names[0]).toBeTruthy();
    expect(names[1]).toBe(names[0]);
  });
});

describe("SegmentedField", () => {
  it("error_is_linked_to_the_group_named_by_the_visible_label", () => {
    const html = renderToStaticMarkup(
      <SegmentedField
        id="basis"
        name="basis"
        label="Bruto o neto"
        options={OPTIONS}
        value=""
        error="Elige una opción"
        onChange={() => {}}
      />,
    );

    expect(html).toContain('id="basis-label"');
    expect(html).toContain('aria-labelledby="basis-label"');
    expect(html).toContain('aria-describedby="basis-error"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toMatch(/id="basis-error"[^>]*>Elige una opción</);
  });
});
