import { describe, expect, it } from "vitest";
import { errorKey } from "./auth-form";

describe("errorKey", () => {
  it("maps Better Auth codes to a translated message", () => {
    expect(errorKey("INVALID_EMAIL_OR_PASSWORD")).toBe("invalidCredentials");
    expect(errorKey("USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")).toBe(
      "userExists",
    );
    expect(errorKey("PASSWORD_TOO_SHORT")).toBe("weakPassword");
  });

  it("falls back to a generic message", () => {
    expect(errorKey("SOMETHING_NEW")).toBe("generic");
    expect(errorKey(undefined)).toBe("generic");
  });
});
