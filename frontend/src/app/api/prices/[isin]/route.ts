import { NextResponse } from "next/server";
import { getApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { PRICE_RANGES } from "@/lib/price-ranges";
import { getSession } from "@/lib/auth/session";

/**
 * Closes of one instrument for the chart of a position's details. The browser cannot reach the
 * backend, so it asks here and the session decides who is answered.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ isin: string }> },
): Promise<NextResponse> {
  if (!(await getSession()))
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const range = new URL(request.url).searchParams.get("range") ?? "1y";
  const { isin } = await params;
  if (!PRICE_RANGES.includes(range as (typeof PRICE_RANGES)[number]))
    return NextResponse.json({ error: "invalid-range" }, { status: 422 });
  try {
    const api = await getApiClient();
    const history = await api.getInstrumentPrices(
      isin,
      range as (typeof PRICE_RANGES)[number],
    );
    return NextResponse.json(history, {
      headers: { "Cache-Control": "no-store" }, // financial data is never stored
    });
  } catch (e) {
    if (e instanceof ApiError && e.info.kind === "problem")
      return NextResponse.json(
        { error: e.info.code },
        { status: e.info.status },
      );
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
