import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

const PUBLIC_PATHS = ["/acceso", "/registro"];

/**
 * Optimistic gate: no session cookie, no page. The cookie only proves a session may exist;
 * `requireSession` checks it against the database before any data is read.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const signedIn = getSessionCookie(request) !== null;
  const isPublic = PUBLIC_PATHS.includes(pathname);
  if (!signedIn && !isPublic)
    return NextResponse.redirect(new URL("/acceso", request.url));
  if (signedIn && isPublic)
    return NextResponse.redirect(new URL("/", request.url));
  return NextResponse.next();
}

export const config = {
  // everything but the auth API, Next internals and static files
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
