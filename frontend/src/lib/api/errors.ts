import type { Problem } from "./generated";

/** Why a backend call failed; each kind has its own screen state. */
export type ApiErrorKind =
  | { kind: "network" } // no answer: backend down, DNS, timeout
  | {
      kind: "problem";
      status: number;
      code: Problem["code"];
      detail: string | null;
    }
  | { kind: "invalid-response"; reason: string }; // answered, but not as the contract says

/** Typed failure of an `ApiClient` call. Carries codes, never user-facing text. */
export class ApiError extends Error {
  readonly info: ApiErrorKind;

  constructor(info: ApiErrorKind, options?: ErrorOptions) {
    super(
      info.kind === "problem" ? `${info.status} ${info.code}` : info.kind,
      options,
    );
    this.name = "ApiError";
    this.info = info;
  }
}

/** Runs a call and returns the data or the typed error, so a screen can show a state instead of crashing. */
export async function attempt<T>(
  call: Promise<T>,
): Promise<{ ok: true; data: T } | { ok: false; error: ApiError }> {
  try {
    return { ok: true, data: await call };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e };
    throw e; // a bug, not an API failure
  }
}
