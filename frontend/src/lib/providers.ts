import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * Public websites by provider id (both the mock and the backend spellings).
 * Providers not listed render without a link.
 */
const SITES: Readonly<Record<string, string>> = {
  "trading-212": "https://www.trading212.com",
  trading212: "https://www.trading212.com",
  "trade-republic": "https://traderepublic.com",
  traderepublic: "https://traderepublic.com",
  myinvestor: "https://myinvestor.es",
  revolut: "https://www.revolut.com",
  bbva: "https://www.bbva.es",
  santander: "https://www.santander.com",
  abanca: "https://www.abanca.com",
};

/** Website of a provider, or `undefined` when it is not known. */
export function providerSite(providerId: string): string | undefined {
  return SITES[providerId];
}

/**
 * Letters for the fallback mark: the first letter of up to two words.
 *
 * @param name - Provider display name.
 */
export function monogram(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

/** Logo files of a provider: one for the light theme and one for the dark theme. */
export type ProviderLogo = {
  light: string;
  dark: string;
  width: number;
  height: number;
  /** Share of the 1.5 × text-height cap this logo may use; wide wordmarks need less to weigh the same as an icon. */
  scale: number;
};

/** Logos that keep their own wide proportions; every other logo is a 1:1 icon. */
const WIDE_LOGOS: ReadonlySet<string> = new Set(["bbva"]);

/**
 * Local logos `public/providers/<id>.svg` (light theme) and `<id>-dark.svg` (dark theme), with the
 * id without hyphens so the mock's `trading-212` and the backend's `trading212` share files.
 * `undefined` unless both files exist. Logos are 1:1 icons 32 px high, except BBVA's wordmark (its own 3.3:1).
 *
 * @param providerId - Provider id.
 * @param dir - Folder to look in; only tests change it.
 */
export function providerLogo(
  providerId: string,
  dir: string = join(process.cwd(), "public", "providers"),
): ProviderLogo | undefined {
  // the id comes from the API: keep it from walking out of the folder
  if (!/^[a-z0-9-]+$/.test(providerId)) return undefined;
  const base = providerId.replaceAll("-", "");
  return existsSync(join(dir, `${base}.svg`)) &&
    existsSync(join(dir, `${base}-dark.svg`))
    ? {
        light: `/providers/${base}.svg`,
        dark: `/providers/${base}-dark.svg`,
        ...(WIDE_LOGOS.has(base)
          ? { width: 107, height: 32, scale: 0.62 }
          : { width: 32, height: 32, scale: 1 }),
      }
    : undefined;
}

/** Brand spellings the backend does not always send (it may return the id in lower case). */
const BRAND_NAMES: Readonly<Record<string, string>> = {
  myinvestor: "MyInvestor",
  bbva: "BBVA",
  santander: "Santander",
  trading212: "Trading 212",
  "trading-212": "Trading 212",
};

/**
 * Display name of every connection's provider, with the brand spelling where it is known.
 *
 * @param connections - Connections with their provider id and the name the backend gave.
 * @returns `[providerId, name]` pairs, ready for `new Map`.
 */
export function providerNameEntries(
  connections: readonly { provider_id: string; provider_name: string }[],
): [string, string][] {
  return connections.map((c) => [
    c.provider_id,
    BRAND_NAMES[c.provider_id] ?? c.provider_name,
  ]);
}

/**
 * Providers that could not be read well: a connection that is not `ok`, or a warning.
 *
 * @returns Their ids.
 */
export function troubledProviders(
  connections: readonly { provider_id: string; status: string }[],
  warnings: readonly { provider_id: string }[],
): Set<string> {
  return new Set(
    [...connections.filter((c) => c.status !== "ok"), ...warnings].map(
      (x) => x.provider_id,
    ),
  );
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
