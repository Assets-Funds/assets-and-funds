import { ratio } from "@/lib/decimal";
import type { Account } from "@/lib/api/generated";

/**
 * Parses `CASH_RATES` (`"trading212=4.25,myinvestor=0.3"`, percentages) into decimal fractions by
 * provider id. Malformed entries are ignored.
 *
 * @param raw - Value of the environment variable.
 */
export function parseCashRates(raw: string | undefined): Map<string, string> {
  const rates = new Map<string, string>();
  for (const entry of (raw ?? "").split(",")) {
    const [id, pct] = entry.split("=").map((x) => x.trim());
    if (id && pct && /^[a-z0-9-]+$/.test(id) && /^\d+(\.\d+)?$/.test(pct))
      rates.set(id, ratio(pct, "100"));
  }
  return rates;
}

/**
 * Fills in the interest rate of accounts whose rate the backend does not report.
 * shortcut: the backend exposes no way to set a rate yet; until it does, the user keeps them in
 * `CASH_RATES` (`.env.local`, never committed). Remove this when `interest_rate` comes filled.
 *
 * @param accounts - Cash accounts as the API returns them.
 * @param rates - Fractions by provider id, from {@link parseCashRates}.
 */
export function withKnownRates(
  accounts: readonly Account[],
  rates: ReadonlyMap<string, string>,
): readonly Account[] {
  return accounts.map((a) => {
    const known = rates.get(a.provider_id);
    const reported = Number(a.interest_rate.effective ?? 0) > 0; // comparison only
    return known && !reported
      ? { ...a, interest_rate: { configured: known, effective: known } }
      : a;
  });
}
