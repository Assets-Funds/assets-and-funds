import { describe, expect, it } from "vitest";
import type { Account } from "@/lib/api/generated";
import { parseCashRates, weightedRate, withKnownRates } from "./rates";

describe("cash rates", () => {
  it("parses percentages into fractions and skips junk", () => {
    const r = parseCashRates("a=4.25, b=0.3,bad,=3,c=x");
    expect([...r]).toEqual([
      ["a", "0.042500"],
      ["b", "0.003000"],
    ]);
  });

  it("only fills accounts whose rate is missing or zero", () => {
    const mk = (provider: string, effective: string | null): Account =>
      ({
        provider_id: provider,
        interest_rate: { configured: null, effective },
      }) as Account;
    const out = withKnownRates(
      [mk("a", null), mk("a", "0"), mk("a", "0.01"), mk("z", null)],
      new Map([["a", "0.04"]]),
    );
    expect(out.map((x) => x.interest_rate.effective)).toEqual([
      "0.04",
      "0.04",
      "0.01",
      null,
    ]);
  });
});

describe("weightedRate", () => {
  const acc = (balance: string, rate: string | null) => ({
    balance_eur: { amount: balance },
    interest_rate: { effective: rate },
  });
  it("weights each rate by its balance", () => {
    expect(weightedRate([acc("300", "0.04"), acc("100", "0.02")])).toBe(
      "0.035000",
    );
  });
  it("returns null without balance", () => {
    expect(weightedRate([acc("0", "0.04"), acc("10", null)])).toBeNull();
  });
});
