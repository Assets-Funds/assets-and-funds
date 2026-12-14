import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "enc:";

function key(): Buffer {
  const raw = Buffer.from(process.env.IBAN_KEY ?? "", "base64");
  if (raw.length !== 32)
    throw new Error("IBAN_KEY must be 32 bytes encoded as base64");
  return raw;
}

/**
 * Encrypts an IBAN with AES-256-GCM using `IBAN_KEY`, in the form kept in the environment.
 *
 * @param iban - IBAN in clear.
 * @returns `enc:` followed by the IV, the auth tag and the ciphertext, base64 and dot separated.
 */
export function encryptIban(iban: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(iban, "utf8"), cipher.final()]);
  return `${PREFIX}${[iv, cipher.getAuthTag(), body].map((b) => b.toString("base64")).join(".")}`;
}

/**
 * Reads the IBAN of a provider from the environment (`TRADING_212_IBAN` for `trading-212`).
 * Values starting with `enc:` are decrypted with `IBAN_KEY`; anything else is used as is.
 * Server only: the value never reaches the browser unless a signed-in user asks for it.
 *
 * @param providerId - Provider id, as the API gives it.
 * @returns The IBAN without spaces, or `null` when it is not configured or cannot be decrypted.
 */
export function ibanOf(providerId: string): string | null {
  const name = `${providerId.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_IBAN`;
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  if (!raw.startsWith(PREFIX)) return raw.replace(/\s/g, "");
  try {
    const [iv, tag, body] = raw
      .slice(PREFIX.length)
      .split(".")
      .map((p) => Buffer.from(p, "base64"));
    if (!iv || !tag || !body) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()])
      .toString("utf8")
      .replace(/\s/g, "");
  } catch {
    return null; // wrong key or tampered value: treated as not configured
  }
}
