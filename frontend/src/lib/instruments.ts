import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Yahoo Finance page to check the current price of an instrument. Looks the ISIN up (exact across
 * exchanges) and falls back to the ticker; `undefined` when it has neither.
 *
 * @param instrument - ISIN and ticker of the instrument.
 */
export function yahooFinanceUrl(instrument: {
  isin: string | null;
  symbol: string | null;
}): string | undefined {
  if (instrument.isin)
    return `https://finance.yahoo.com/lookup?s=${encodeURIComponent(instrument.isin)}`;
  if (instrument.symbol)
    return `https://finance.yahoo.com/quote/${encodeURIComponent(instrument.symbol)}`;
  return undefined;
}

/**
 * Local logo of a company, if `public/companies/<ISIN>.svg` exists. Logos are served from our own
 * files on purpose: asking a third-party logo service would tell it what the user holds.
 *
 * @param isin - ISIN of the instrument, from the API.
 * @param dir - Folder to look in (overridable for tests).
 */
export function companyLogo(
  isin: string | null,
  dir: string = join(process.cwd(), "public", "companies"),
): string | undefined {
  // the ISIN comes from the API: keep it from walking out of the folder
  if (!isin || !/^[A-Z0-9]{12}$/.test(isin)) return undefined;
  return existsSync(join(dir, `${isin}.svg`))
    ? `/companies/${isin}.svg`
    : undefined;
}
