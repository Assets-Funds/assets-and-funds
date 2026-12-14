import { cookies } from "next/headers";

/** True when the visitor turned privacy mode on (cookie read on the server, so the HTML ships without amounts). */
export async function getPrivacy(): Promise<boolean> {
  return (await cookies()).get("privacy")?.value === "1";
}

/** True when the visitor collapsed the sidebar (cookie read on the server, so there is no flash on load). */
export async function getSidebarCollapsed(): Promise<boolean> {
  return (await cookies()).get("sidebar")?.value === "collapsed";
}
