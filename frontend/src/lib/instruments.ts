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
 * not enough to build one: MyInvestor instruments by ISIN and US stocks and ETFs at Trading 212.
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
      if (!instrument.isin) return undefined;
      if (instrument.kind === "fund")
        return `https://myinvestor.es/inversion/fondos-inversion/buscador/?name=${encodeURIComponent(instrument.isin)}`;
      if (instrument.kind === "stock" || instrument.kind === "etf") {
        const productType = instrument.kind === "stock" ? "RV" : "ETF";
        return `https://myinvestor.es/inversion/broker/?suggest=${encodeURIComponent(instrument.isin)}&productType=${productType}`;
      }
      return undefined;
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
