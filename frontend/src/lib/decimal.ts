const SCALE = 12;
const ONE = 10n ** BigInt(SCALE);

/**
 * Parses a decimal string (as the API sends them) to an integer scaled by
 * 10^12, so sums and ratios never touch floats. Extra digits are truncated.
 *
 * @throws If the text is not a plain decimal.
 */
export function toScaled(value: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!m) throw new Error("not a decimal string");
  const n =
    BigInt(m[2] ?? "0") * ONE +
    BigInt((m[3] ?? "").padEnd(SCALE, "0").slice(0, SCALE));
  return m[1] ? -n : n;
}

/** Orders two decimal strings numerically (for `Array.sort`). */
export function compareDecimal(a: string, b: string): number {
  const d = toScaled(a) - toScaled(b);
  return d < 0n ? -1 : d > 0n ? 1 : 0;
}

/** Sum of decimal strings, as a decimal string. */
export function sumDecimals(values: readonly string[]): string {
  const total = values.reduce((acc, v) => acc + toScaled(v), 0n);
  const abs = total < 0n ? -total : total;
  const frac = (abs % ONE).toString().padStart(SCALE, "0");
  return `${total < 0n ? "-" : ""}${abs / ONE}.${frac}`;
}

/**
 * `part / total` as a decimal fraction string with 6 digits (`"0.123457"`),
 * or `"0"` when the total is zero.
 */
export function ratio(part: string, total: string): string {
  const t = toScaled(total);
  if (t === 0n) return "0";
  const r = (toScaled(part) * 1_000_000n) / t;
  const abs = r < 0n ? -r : r;
  return `${r < 0n ? "-" : ""}${abs / 1_000_000n}.${(abs % 1_000_000n).toString().padStart(6, "0")}`;
}

/**
 * A zero from a provider that could not be read well is a missing figure, not a balance.
 *
 * @param amount - Decimal string from the API.
 * @param hasProblem - The provider has a warning or a connection that is not `ok`.
 */
export function isUnverifiedZero(amount: string, hasProblem: boolean): boolean {
  return hasProblem && Number(amount) === 0;
}
