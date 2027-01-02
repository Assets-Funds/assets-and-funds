import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProfileForm, type ProfileLabels } from "./profile-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));

const labels: ProfileLabels = {
  name: "Name",
  rename: "Change name",
  save: "Save",
  cancel: "Cancel",
  saved: "Saved",
  choose: "Add picture",
  change: "Change picture",
  remove: "Remove picture",
  invalidImage: "Invalid",
  generic: "Failed",
};

const render = (image: string | null = null, hidden = false): string =>
  renderToStaticMarkup(
    <ProfileForm
      name="Demo User"
      email="demo@example.com"
      image={image}
      hidden={hidden}
      labels={labels}
    />,
  );

const buttons = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);

describe("ProfileForm", () => {
  it("ProfileForm_closed_showsNameEmailAndNoField", () => {
    const html = render();

    expect(html).toContain(">Demo User<");
    expect(html).toContain("demo@example.com");
    expect(html).toContain('aria-label="Change name"');
    expect(html).not.toContain('name="name"');
  });

  it.each([
    [null, "Add picture", false],
    ["data:image/png;base64,AA==", "Change picture", true],
  ])("ProfileForm_image_%s_offers_%s", (image, action, removable) => {
    const html = render(image);

    expect(html).toContain(`aria-label="${action}"`);
    expect(html.includes("Remove picture")).toBe(removable);
  });

  it("ProfileForm_privacy_disablesEveryButtonWithTheReason", () => {
    const html = render("data:image/png;base64,AA==", true);

    expect(buttons(html)).toHaveLength(3);
    for (const button of buttons(html)) {
      expect(button).toContain('disabled=""');
      expect(button).toContain('aria-describedby="edit-locked"');
    }
  });
});
