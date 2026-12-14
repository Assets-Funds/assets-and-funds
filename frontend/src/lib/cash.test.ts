import { describe, expect, it } from "vitest";
import type { Account } from "@/lib/api/generated";
import { mergeRetentions } from "./cash";

const acc = (
  id: string,
  provider: string,
  channel: Account["source"]["channel"],
  amount: string,
): Account =>
  ({
    id,
    provider_id: provider,
    name: id,
    iban_masked: null,
    balance: { amount, currency: "EUR" },
    balance_eur: { amount, currency: "EUR" },
    source: { provider, channel },
  }) as Account; // only the fields the function reads

describe("mergeRetentions", () => {
  it("keeps the manual row and reports the PSD2 excess as a retention", () => {
    const r = mergeRetentions([
      acc("m", "santander", "manual", "100"),
      acc("p", "santander", "psd2", "130.50"),
      acc("b", "bbva", "psd2", "50"),
    ]);
    expect(r.accounts.map((a) => a.id)).toEqual(["m", "b"]);
    expect(Number(r.retention.get("m")?.amount)).toBeCloseTo(30.5, 5);
  });

  it("reports no retention when the PSD2 balance is not higher", () => {
    const r = mergeRetentions([
      acc("m", "santander", "manual", "100"),
      acc("p", "santander", "psd2", "90"),
    ]);
    expect(r.accounts).toHaveLength(1);
    expect(r.retention.size).toBe(0);
  });
});
