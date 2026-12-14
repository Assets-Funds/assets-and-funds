import { randomBytes } from "node:crypto";
import { encryptIban } from "../src/lib/iban-vault";

/**
 * `bun scripts/encrypt-iban.ts --key` prints a new IBAN_KEY.
 * `IBAN_KEY=<key> bun scripts/encrypt-iban.ts <IBAN>` prints the `enc:` value for the .env file.
 */
const arg = process.argv[2];
if (arg === "--key") console.log(randomBytes(32).toString("base64"));
else if (arg) console.log(encryptIban(arg));
else console.error("usage: --key | <IBAN>");
