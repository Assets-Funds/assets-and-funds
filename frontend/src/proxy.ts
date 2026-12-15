import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { decideGate, needsSessionCheck } from "@/lib/auth/gate";
import { auth } from "@/lib/auth/server";

/** Better Auth session cookies (token and cached data, with or without `__Secure-`). */
const SESSION_COOKIE_MARK = "better-auth.session_";

/**
 * Optimistic gate: no session cookie, no page. On private pages the cookie only proves a
 * session may exist; `requireSession` checks it against the database before any data is read.
 * On the auth pages the cookie is checked here, so a stale one cannot loop back to `/`.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const hasCookie = getSessionCookie(request) !== null;
  const validSession =
    needsSessionCheck(pathname, hasCookie) &&
    (await auth.api.getSession({ headers: request.headers })) !== null;
  switch (decideGate(pathname, hasCookie, validSession)) {
    case "toSignIn":
      return NextResponse.redirect(new URL("/acceso", request.url));
    case "toHome":
      return NextResponse.redirect(new URL("/", request.url));
    case "clearCookie":
      return clearSessionCookies(request);
    case "pass":
      return NextResponse.next();
  }
}

/** Renders the page and drops the stale session cookies from the browser. */
function clearSessionCookies(request: NextRequest): NextResponse {
  const response = NextResponse.next();
  for (const { name } of request.cookies.getAll())
    if (name.includes(SESSION_COOKIE_MARK)) response.cookies.delete(name);
  return response;
}

export const config = {
  // everything but the auth API, Next internals and static files
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
