import { afterEach, describe, expect, it, vi } from "vitest";

import { encryptIban, ibanOf } from "./iban-vault";

const KEY = Buffer.alloc(32, 7).toString("base64");

afterEach(() => vi.unstubAllEnvs());

describe("iban vault", () => {
  it("round-trips an encrypted value and names the variable after the provider", () => {
    vi.stubEnv("IBAN_KEY", KEY);
    vi.stubEnv("TRADING_212_IBAN", encryptIban("ES00 0000 0000 00 0000001234"));
    expect(ibanOf("trading-212")).toBe("ES0000000000000000001234");
  });
  it("accepts a plain value and returns null when missing", () => {
    vi.stubEnv("BBVA_IBAN", "ES00 1111");
    expect(ibanOf("bbva")).toBe("ES001111");
    expect(ibanOf("abanca")).toBeNull();
  });
  it("returns null when the key is wrong", () => {
    vi.stubEnv("IBAN_KEY", KEY);
    vi.stubEnv("SANTANDER_IBAN", encryptIban("ES0000"));
    vi.stubEnv("IBAN_KEY", Buffer.alloc(32, 9).toString("base64"));
    expect(ibanOf("santander")).toBeNull();
  });
});
