"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";
import { getApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { normalizeToken } from "@/lib/token-field";

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Flips privacy mode (cookie) and re-renders every page. */
export async function togglePrivacy(): Promise<void> {
  const jar = await cookies();
  jar.set("privacy", jar.get("privacy")?.value === "1" ? "0" : "1", {
    maxAge: ONE_YEAR,
    path: "/",
    sameSite: "lax",
  });
  revalidatePath("/", "layout");
}

/** Switches between Spanish and English (cookie) and re-renders every page. */
export async function toggleLocale(): Promise<void> {
  const jar = await cookies();
  jar.set("locale", jar.get("locale")?.value === "en-GB" ? "es-ES" : "en-GB", {
    maxAge: ONE_YEAR,
    path: "/",
    sameSite: "lax",
  });
  revalidatePath("/", "layout");
}

/** Ends the session (database row and cookie) and goes to the sign-in page. */
export async function signOut(): Promise<void> {
  await auth.api.signOut({ headers: await headers() });
  redirect("/acceso");
}

/** What the token form shows: the backend's outcome, or `error` when the backend could not be reached. */
export type TokenResult = "ok" | "skipped" | "locked" | "failed" | "error";

/**
 * Sends a provider's web token to the backend and refreshes the data when it was accepted.
 * The token is only forwarded: not logged, not stored, not returned.
 *
 * @param connectionId - Connection whose token is being renewed.
 * @param token - Token pasted by the user (no `Bearer` prefix).
 * @returns The outcome to show.
 */
export async function updateConnectionToken(
  connectionId: string,
  token: string,
): Promise<TokenResult> {
  const clean = normalizeToken(token);
  if (!connectionId || !clean) return "failed";
  try {
    const { outcome } = await (
      await getApiClient()
    ).postConnectionSession(connectionId, clean);
    if (outcome === "ok") revalidatePath("/", "layout");
    return outcome;
  } catch (e) {
    if (e instanceof ApiError) return "error";
    throw e; // a bug, not an API failure
  }
}
