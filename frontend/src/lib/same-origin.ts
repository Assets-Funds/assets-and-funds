import type { NextRequest } from "next/server";

/**
 * Guards a route handler that writes or reads private data from a POST: a browser always sends
 * `Origin` with one, so anything but our own host is cross-site.
 */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host =
    // chained proxies send a list: the first is ours, as in Next's server actions
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");
  return URL.parse(origin ?? "")?.host === host;
}
