export type Locale = "es-ES" | "en-GB";

/** Time zone used to display instants; accounting dates are never converted. */
const DISPLAY_TZ = "Europe/Madrid";

const MINUS = "−";

/** Replaces the hyphen-minus Intl writes with the typographic minus the design asks for. */
function typographicMinus(parts: Intl.NumberFormatPart[]): string {
  return parts.map((p) => (p.type === "minusSign" ? MINUS : p.value)).join("");
}

/**
 * Formats a decimal-string amount with its currency, e.g. `1.234,50 €`.
 * The string goes straight to `Intl`, so no precision is lost.
 *
 * @param amount - Decimal string such as `"1024310.55"`.
 * @param currency - ISO 4217 code.
 * @param locale - Active locale.
 */
export function formatMoney(
  amount: string,
  currency: string,
  locale: Locale,
): string {
  const nf = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    useGrouping: "always", // Spanish skips the dot in 4-digit numbers otherwise
  });
  return typographicMinus(nf.formatToParts(amount as unknown as number)); // Intl accepts decimal strings; lib types say number
}

/**
 * Formats a decimal quantity (units, shares) without currency.
 *
 * @param value - Decimal string.
 * @param locale - Active locale.
 */
export function formatQuantity(value: string, locale: Locale): string {
  const nf = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 4,
    useGrouping: "always",
  });
  return typographicMinus(nf.formatToParts(value as unknown as number));
}

/**
 * Formats a decimal fraction as a percentage: `"0.0325"` becomes `3,25 %`.
 *
 * @param fraction - Decimal fraction string.
 * @param locale - Active locale.
 */
export function formatPercent(fraction: string, locale: Locale): string {
  const nf = new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return typographicMinus(nf.formatToParts(fraction as unknown as number));
}

/**
 * Formats an instant as date and time in Madrid time.
 *
 * @param iso - ISO 8601 datetime with offset.
 * @param locale - Active locale.
 */
export function formatDateTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: DISPLAY_TZ,
  }).format(new Date(iso));
}

/**
 * Formats a calendar date (no time, no time zone) such as a booking date.
 *
 * @param date - ISO 8601 date, `YYYY-MM-DD`.
 * @param locale - Active locale.
 */
export function formatDate(date: string, locale: Locale): string {
  // a date has no instant: format it in UTC so no time zone can move the day
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Formats a calendar date short, for chart axes: `13 dic` / `13 Dec`.
 *
 * @param date - ISO 8601 date, `YYYY-MM-DD`.
 * @param locale - Active locale.
 * @param withYear - Month and two-digit year (`dic 26`), for ranges longer than a year.
 */
export function formatShortDate(
  date: string,
  locale: Locale,
  withYear = false,
): string {
  return new Intl.DateTimeFormat(locale, {
    day: withYear ? undefined : "numeric",
    month: "short",
    year: withYear ? "2-digit" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Formats a file size with the unit that fits (B, kB, MB).
 *
 * @param bytes - Size in bytes.
 * @param locale - Active locale.
 */
export function formatBytes(bytes: number, locale: Locale): string {
  const [value, unit] =
    bytes < 1000
      ? ([bytes, "byte"] as const)
      : bytes < 1_000_000
        ? ([bytes / 1000, "kilobyte"] as const)
        : ([bytes / 1_000_000, "megabyte"] as const);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "narrow",
    maximumFractionDigits: 1,
  }).format(value);
}

/**
 * Masks an amount for privacy mode but keeps the currency symbol where the locale puts it
 * (`•••• €` in Spanish, `€••••` in English).
 *
 * @param currency - ISO 4217 code.
 * @param locale - Active locale.
 */
export function maskMoney(currency: string, locale: Locale): string {
  let masked = false;
  return new Intl.NumberFormat(locale, { style: "currency", currency })
    .formatToParts(0)
    .map((p) => {
      if (!["integer", "decimal", "fraction", "group"].includes(p.type))
        return p.value;
      if (masked) return "";
      masked = true;
      return "••••";
    })
    .join("");
}
