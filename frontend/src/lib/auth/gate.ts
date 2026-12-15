/** Pages for people without a session. */
const AUTH_PATHS = ["/acceso", "/registro"];
/** Readable without a session: linked from the sign-in page. */
const OPEN_PATHS = ["/privacidad", "/terminos", "/contacto"];

/** What the proxy does with a request. */
export type GateAction = "pass" | "toSignIn" | "toHome" | "clearCookie";

/** Whether the proxy must check the session cookie against the database for this request. */
export function needsSessionCheck(
  pathname: string,
  hasCookie: boolean,
): boolean {
  return hasCookie && AUTH_PATHS.includes(pathname);
}

/**
 * Decides where a request goes. The cookie alone only proves a session may exist, so on the
 * auth pages it is checked first: trusting it there sends a stale cookie back to `/`, which
 * `requireSession` returns to `/acceso`, in a loop.
 *
 * @param validSession - Result of the database check; only read when `needsSessionCheck`.
 */
export function decideGate(
  pathname: string,
  hasCookie: boolean,
  validSession: boolean,
): GateAction {
  if (needsSessionCheck(pathname, hasCookie))
    return validSession ? "toHome" : "clearCookie";
  const isPublic =
    AUTH_PATHS.includes(pathname) || OPEN_PATHS.includes(pathname);
  if (!hasCookie && !isPublic) return "toSignIn";
  return "pass";
}
