"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";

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
