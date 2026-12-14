import { NextResponse } from "next/server";
import { ibanOf } from "@/lib/iban-vault";
import { getSession } from "@/lib/auth/session";

/**
 * Full IBAN of a provider, asked by the browser only when the details of an account are open.
 * It is read from the server environment, decrypted here and never stored or cached.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ provider: string }> },
): Promise<NextResponse> {
  if (!(await getSession()))
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  const { provider } = await params;
  const iban = /^[a-z0-9-]{1,40}$/.test(provider) ? ibanOf(provider) : null;
  if (!iban) return NextResponse.json({ error: "not-found" }, { status: 404 });
  return NextResponse.json(
    { iban },
    { headers: { "Cache-Control": "no-store" } },
  );
}
