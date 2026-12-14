import { compareDecimal, sumDecimals } from "@/lib/decimal";
import type { Account, Money } from "@/lib/api/generated";

/**
 * Cash accounts with the duplicates of a provider folded into one row. When a provider has a
 * manual account and a PSD2 one, only the manual row is kept and the amount by which the PSD2
 * balance exceeds it is reported as a retention (funds the bank holds back).
 *
 * @param accounts - Every cash account.
 * @returns The rows to show, and the retention (in EUR) of the rows that have one.
 */
export function mergeRetentions(accounts: readonly Account[]): {
  accounts: readonly Account[];
  retention: ReadonlyMap<string, Money>;
} {
  const retention = new Map<string, Money>();
  const dropped = new Set<string>();
  for (const manual of accounts) {
    if (manual.source.channel !== "manual") continue;
    const psd2 = accounts.find(
      (a) =>
        a.provider_id === manual.provider_id && a.source.channel === "psd2",
    );
    if (!psd2 || dropped.has(psd2.id)) continue;
    dropped.add(psd2.id);
    const diff = sumDecimals([
      psd2.balance_eur.amount,
      `-${manual.balance_eur.amount}`,
    ]);
    if (compareDecimal(diff, "0") > 0)
      retention.set(manual.id, { amount: diff, currency: "EUR" });
  }
  return { accounts: accounts.filter((a) => !dropped.has(a.id)), retention };
}
