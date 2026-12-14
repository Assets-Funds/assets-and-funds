import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Instrument } from "@/lib/api/generated";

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
 * Public page of an instrument at the provider that holds it, or `undefined` when the API data is
 * not enough to build one: MyInvestor funds by ISIN and US stocks and ETFs at Trading 212.
 *
 * @param providerId - Provider id, in the mock or the backend spelling.
 * @param instrument - Kind and identifiers of the instrument.
 */
export function providerInstrumentUrl(
  providerId: string,
  instrument: Pick<Instrument, "isin" | "symbol" | "kind">,
): string | undefined {
  switch (providerId.replaceAll("-", "")) {
    case "myinvestor":
      // `name` is the site's own search box: it also takes ISINs, but it is not documented
      return instrument.kind === "fund" && instrument.isin
        ? `https://myinvestor.es/inversion/fondos-inversion/buscador/?name=${encodeURIComponent(instrument.isin)}`
        : undefined;
    case "trading212": {
      // shortcut: US listings only; the API tickers of other markets do not say which page they
      // have. Cover them when the backend sends the short name and the market.
      const ticker = /^([A-Z0-9]+)_US_EQ$/.exec(instrument.symbol ?? "")?.[1];
      return ticker
        ? `https://www.trading212.com/trading-instruments/invest/${ticker}.US`
        : undefined;
    }
    default:
      return undefined;
  }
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
