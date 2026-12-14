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
};

/** Logos drawn on a square canvas (the rest are 4:1); they are shown larger so the wordmark reads. */
const SQUARE_LOGOS: ReadonlySet<string> = new Set(["bbva"]);

/**
 * Local logos `public/providers/<id>.svg` (light theme) and `<id>-dark.svg` (dark theme), with the
 * id without hyphens so the mock's `trading-212` and the backend's `trading212` share files.
 * `undefined` unless both files exist. Every logo sits on a 4:1 canvas, except BBVA's (1:1).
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
        ...(SQUARE_LOGOS.has(base)
          ? { width: 48, height: 48 }
          : { width: 128, height: 32 }),
      }
    : undefined;
}
