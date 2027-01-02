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
 * @param signed - Write `+` on positive figures, for variations. Zero has no sign.
 */
export function formatMoney(
  amount: string,
  currency: string,
  locale: Locale,
  signed = false,
): string {
  const nf = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    useGrouping: "always", // Spanish skips the dot in 4-digit numbers otherwise
    signDisplay: signed ? "exceptZero" : "auto",
  });
  return typographicMinus(nf.formatToParts(amount as unknown as number)); // Intl accepts decimal strings; lib types say number
}

/**
 * Formats a number for an axis, e.g. `1,2 M€`. Only for scales: a figure the user reads as their
 * own goes through `formatMoney`, which keeps the decimal string.
 *
 * @param value - Position on the scale.
 * @param currency - ISO 4217 code.
 * @param locale - Active locale.
 */
export function formatCompactMoney(
  value: number,
  currency: string,
  locale: Locale,
): string {
  const nf = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 2,
  });
  return typographicMinus(nf.formatToParts(value));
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
 * @param signed - Write `+` on positive figures, for variations. Zero has no sign.
 */
export function formatPercent(
  fraction: string,
  locale: Locale,
  signed = false,
): string {
  const nf = new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: signed ? "exceptZero" : "auto",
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
 * Formats the month of a calendar date: `diciembre` / `December`.
 *
 * @param date - ISO 8601 date, `YYYY-MM-DD`.
 * @param locale - Active locale.
 * @param withYear - Add the year (`diciembre de 2029`).
 */
export function formatMonth(
  date: string,
  locale: Locale,
  withYear = false,
): string {
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: withYear ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Formats the month and year of a calendar date short, for chart labels: `dic 2029` / `Dec 2029`.
 *
 * @param date - ISO 8601 date, `YYYY-MM-DD`.
 * @param locale - Active locale.
 */
export function formatShortMonth(date: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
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
  const instant = new Date(`${date}T00:00:00Z`);
  const short = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
      instant,
    );
  if (!withYear) return short({ day: "numeric", month: "short" });
  // the year is built by hand: ICU versions disagree on its pattern (`Dec ’25` on the
  // server, `Dec 25` in the browser) and the difference breaks hydration
  const year = String(instant.getUTCFullYear() % 100).padStart(2, "0");
  return `${short({ month: "short" })} ${year}`;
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
    unitDisplay: "short",
    maximumFractionDigits: 1,
  }).format(value);
}

/** `application/pdf` reads as `PDF`: the subtype is the name people know. */
export function formatMediaType(mediaType: string): string {
  const subtype = mediaType.split("/").at(-1) ?? mediaType;
  return mediaType.includes("spreadsheet") ? "XLSX" : subtype.toUpperCase();
}

/** Fixed run of squares shown in place of real amounts and quantities in privacy mode. */
const FILLER = "▪▪▪▪▪";

/**
 * Parts of a privacy-mode amount: a fixed run of squares (never derived from the real
 * figure) and the currency symbol, so the UI shows `▪▪▪▪▪ €` in any locale.
 *
 * @param currency - ISO 4217 code.
 * @param locale - Active locale.
 */
export function maskMoney(
  currency: string,
  locale: Locale,
): { filler: string; symbol: string } {
  const symbol =
    new Intl.NumberFormat(locale, { style: "currency", currency })
      .formatToParts(0)
      .find((p) => p.type === "currency")?.value ?? currency;
  return { filler: FILLER, symbol };
}

/** Squares shown instead of a real quantity in privacy mode. */
export function maskQuantity(): string {
  return FILLER;
}
