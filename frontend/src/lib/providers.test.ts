import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { monogram, providerLogo, providerSite } from "./providers";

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

  it("finds a local logo only when the file exists and the id is safe", () => {
    const dir = mkdtempSync(join(tmpdir(), "logos-"));
    writeFileSync(join(dir, "tradingview.png"), "x");
    expect(providerLogo("trading-view", dir)).toBe(
      "/providers/tradingview.png",
    );
    expect(providerLogo("tradingview", dir)).toBe("/providers/tradingview.png");
    expect(providerLogo("santander", dir)).toBeUndefined();
    expect(providerLogo("../tradingview", dir)).toBeUndefined();
  });
});
