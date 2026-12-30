// Starts and stops the real app for the scripts that drive it with a browser.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import type { BrowserContext } from "playwright";
import { blockedIbans } from "./mock-lib";

/** Directory of the frontend. */
export const ROOT = resolve(import.meta.dirname, "..");

/** Returns a port that is free on the loopback interface. */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo; // a TCP server has an address object
  server.close();
  return port;
}

/** Environment of the app: nothing is inherited, and local `.env` values are overridden. */
export async function appEnv(
  database: string,
  origin: string,
  overrides: Partial<Record<"API_MODE" | "API_BASE_URL", string>> = {},
): Promise<NodeJS.ProcessEnv> {
  // `ibanOf` reads the root `.env` when a variable is empty: blocked, so pages show the masked
  // IBAN of the mock data
  const fixtures = join(ROOT, "src/lib/mocks/fixtures");
  const ibans = blockedIbans(
    await Promise.all(
      (await readdir(fixtures)).map((f) => readFile(join(fixtures, f), "utf8")),
    ),
  );
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    API_MODE: "mock",
    API_BASE_URL: "",
    CONTACT_EMAIL: "",
    CASH_RATES: "",
    ...ibans,
    DATABASE_URL: database,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: origin,
    ...overrides,
  };
}

/** Runs a Next command of this app with the given environment only. */
export function runNext(args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  return spawn(join(ROOT, "node_modules/.bin/next"), args, {
    cwd: ROOT,
    env,
    stdio: "inherit",
    detached: true, // own process group, so its workers stop with it
  });
}

/** Stops a process started by `runNext`, with its workers. */
export function stop(child: ChildProcess): void {
  if (child.pid && child.exitCode === null && child.signalCode === null)
    process.kill(-child.pid);
}

/** Waits until the URL answers; throws if the process ends or takes too long. */
export async function waitForServer(
  url: string,
  child: ChildProcess,
): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) break;
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error("The app did not start");
}

/** Signs up a fictitious user and leaves its session cookie in the context. */
export async function signUp(
  context: BrowserContext,
  origin: string,
): Promise<{ email: string; secrets: string[] }> {
  const password = randomBytes(18).toString("hex");
  const email = `demo.${randomBytes(4).toString("hex")}@example.com`;
  const response = await context.request.post(
    `${origin}/api/auth/sign-up/email`,
    {
      headers: { origin },
      data: {
        name: "Usuario de ejemplo",
        email,
        password,
      },
    },
  );
  if (!response.ok()) throw new Error(`Sign-up failed: ${response.status()}`);
  const cookies = await context.cookies();
  if (cookies.length === 0) throw new Error("Sign-up gave no session cookie");
  // what must never show up in the output
  const tokens = cookies.flatMap((c) => {
    const value = decodeURIComponent(c.value);
    return [c.name, c.value, value.split(".")[0] ?? value];
  });
  return { email, secrets: [password, ...tokens] };
}
