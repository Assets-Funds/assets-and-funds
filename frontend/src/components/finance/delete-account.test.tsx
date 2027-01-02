import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DeleteAccount } from "./delete-account";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/lib/auth/client", () => ({ authClient: {} }));

const labels = {
  open: "Close account",
  description: "Deletes everything.",
  cancel: "Cancel",
  password: "Password",
  confirm: "Close for good",
  working: "Wait",
  wrongPassword: "Wrong",
  generic: "Failed",
};

describe("DeleteAccount", () => {
  it("DeleteAccount_closed_showsOnlyTheLink", () => {
    const html = renderToStaticMarkup(<DeleteAccount labels={labels} />);

    expect(html).toMatch(
      /<button[^>]*aria-expanded="false" aria-controls="close-account"[^>]*>Close account</,
    );
    expect(html).toMatch(/<form id="close-account" hidden=""/);
    expect(html).toContain("Deletes everything.");
    expect(html).toMatch(/<input[^>]*type="password"[^>]*required/);
  });
});
