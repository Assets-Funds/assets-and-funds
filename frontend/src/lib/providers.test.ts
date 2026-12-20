import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  monogram,
  isUnverifiedZero,
  troubledProviders,
  providerLogo,
  providerSite,
} from "./providers";

describe("providers", () => {
  it("builds a monogram from the first letters of two words", () => {
    expect(monogram("Trading 212")).toBe("T2");
    expect(monogram("BBVA")).toBe("B");
    expect(monogram("Trade Republic Bank")).toBe("TR");
  });

  it("knows both spellings of a provider site and not unknown ones", () => {
    expect(providerSite("trading-212")).toBe(providerSite("trading212"));
    expect(providerSite("nobody")).toBeUndefined();
  });

  it("finds light and dark logos only when both exist and the id is safe", () => {
    const dir = mkdtempSync(join(tmpdir(), "logos-"));
    writeFileSync(join(dir, "tradingview.svg"), "x");
    expect(providerLogo("tradingview", dir)).toBeUndefined();
    writeFileSync(join(dir, "tradingview-dark.svg"), "x");
    const found = {
      light: "/providers/tradingview.svg",
      dark: "/providers/tradingview-dark.svg",
      scale: 1,
      width: 32,
      height: 32,
    };
    expect(providerLogo("trading-view", dir)).toEqual(found);
    expect(providerLogo("tradingview", dir)).toEqual(found);
    expect(providerLogo("../tradingview", dir)).toBeUndefined();
  });

  it("treats a zero as unverified only when the provider has a problem", () => {
    expect(isUnverifiedZero("0.00", true)).toBe(true);
    expect(isUnverifiedZero("0.00", false)).toBe(false);
    expect(isUnverifiedZero("10.00", true)).toBe(false);
  });

  it("counts a bad connection or a warning as trouble", () => {
    const connections = [
      { provider_id: "a", status: "error" },
      { provider_id: "b", status: "ok" },
    ];
    expect(troubledProviders(connections, [{ provider_id: "c" }])).toEqual(
      new Set(["a", "c"]),
    );
  });
});
