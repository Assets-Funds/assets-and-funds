import { NextResponse, type NextRequest } from "next/server";
import { getApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { normalizeToken } from "@/lib/token-field";

/** What the token update reports: the backend's outcome, or `error` when it could not be reached. */
export type TokenResult = "ok" | "skipped" | "locked" | "failed" | "error";

/** A browser always sends `Origin` with a POST: anything but our own host is cross-site. */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host =
    // chained proxies send a list: the first is ours, as in Next's server actions
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ??
    request.headers.get("host");
  return URL.parse(origin ?? "")?.host === host;
}

/**
 * Sends a provider's web token to the backend. The token is only forwarded: not logged, not
 * stored, not returned.
 *
 * A route and not a server action on purpose: Next runs server actions one at a time, so this
 * slow call would freeze the privacy and language buttons until it answered.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!sameOrigin(request)) return new NextResponse(null, { status: 403 });
  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  const clean =
    typeof body === "object" && body && "token" in body
      ? normalizeToken(String(body.token))
      : "";
  const reply = (result: TokenResult): NextResponse =>
    NextResponse.json({ result });
  if (!clean) return reply("failed");
  try {
    const { outcome } = await (
      await getApiClient()
    ).postConnectionSession(id, clean);
    return reply(outcome);
  } catch (e) {
    if (e instanceof ApiError) return reply("error");
    throw e; // a bug, not an API failure
  }
}
