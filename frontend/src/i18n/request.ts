import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import type { Locale } from "@/lib/format";

/** Locale from the `locale` cookie; Spanish when absent or unknown. */
export default getRequestConfig(async () => {
  const stored = (await cookies()).get("locale")?.value;
  const locale: Locale = stored === "en-GB" ? "en-GB" : "es-ES";
  return {
    locale,
    messages: (
      await import(`../../messages/${locale === "en-GB" ? "en" : "es"}.json`)
    ).default,
  };
});
