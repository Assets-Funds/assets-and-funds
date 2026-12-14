import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./server";

/** Where people without a session are sent. */
export const SIGN_IN_PATH = "/acceso";

/** The current session (validated against the database), or `null`. Cached per request. */
export const getSession = cache(async () =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * The current session; redirects to the sign-in page when there is none.
 * Every server entry that reads financial data goes through this.
 */
export async function requireSession(): Promise<
  NonNullable<Awaited<ReturnType<typeof getSession>>>
> {
  const session = await getSession();
  if (!session) redirect(SIGN_IN_PATH);
  return session;
}
