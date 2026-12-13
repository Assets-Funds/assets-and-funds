import { cookies } from "next/headers";

/** True when the visitor turned privacy mode on (cookie read on the server, so the HTML ships without amounts). */
export async function getPrivacy(): Promise<boolean> {
  return (await cookies()).get("privacy")?.value === "1";
}
