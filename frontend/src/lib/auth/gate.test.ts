import { describe, expect, it } from "vitest";
import { decideGate, needsSessionCheck } from "./gate";

describe("decideGate", () => {
  it("decideGate_privatePageWithoutCookie_sendsToSignIn", () => {
    expect(decideGate("/", false, false)).toBe("toSignIn");
  });

  it("decideGate_privatePageWithCookie_passes", () => {
    expect(decideGate("/", true, false)).toBe("pass");
  });

  it("decideGate_signInWithValidSession_sendsHome", () => {
    expect(decideGate("/acceso", true, true)).toBe("toHome");
  });

  it("decideGate_signInWithStaleCookie_clearsCookie", () => {
    expect(decideGate("/acceso", true, false)).toBe("clearCookie");
    expect(decideGate("/registro", true, false)).toBe("clearCookie");
  });

  it("decideGate_publicPageWithoutCookie_passes", () => {
    expect(decideGate("/acceso", false, false)).toBe("pass");
    expect(decideGate("/privacidad", false, false)).toBe("pass");
  });
});

describe("needsSessionCheck", () => {
  it("needsSessionCheck_privatePage_skipsDatabase", () => {
    expect(needsSessionCheck("/", true)).toBe(false);
  });

  it("needsSessionCheck_signInWithCookie_checksDatabase", () => {
    expect(needsSessionCheck("/acceso", true)).toBe(true);
  });
});
