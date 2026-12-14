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

/**
 * URL of the local logo `public/providers/<id>.png` (id without hyphens, so the mock's
 * `trading-212` and the backend's `trading212` share one file), or `undefined` if the
 * file is not there. All logos share one 3:1 canvas so rows line up.
 *
 * @param providerId - Provider id.
 * @param dir - Folder to look in; only tests change it.
 */
export function providerLogo(
  providerId: string,
  dir: string = join(process.cwd(), "public", "providers"),
): string | undefined {
  // the id comes from the API: keep it from walking out of the folder
  if (!/^[a-z0-9-]+$/.test(providerId)) return undefined;
  const file = `${providerId.replaceAll("-", "")}.png`;
  return existsSync(join(dir, file)) ? `/providers/${file}` : undefined;
}
