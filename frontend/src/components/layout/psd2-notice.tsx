import { AlertTriangle, ArrowRight } from "lucide-react";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { getApiClient } from "@/lib/api/client";
import { attempt } from "@/lib/api/errors";
import { formatDateTime, type Locale } from "@/lib/format";

/**
 * Global warning shown while any balance comes from a PSD2 reading.
 * The date is the latest `as_of` among the PSD2 accounts. Renders nothing
 * when there is no PSD2 data or the API fails (each screen shows its own error).
 */
export async function Psd2Notice(): Promise<React.JSX.Element | null> {
  const result = await attempt((await getApiClient()).getAccounts());
  if (!result.ok) return null;
  // ISO 8601 UTC strings sort chronologically
  const latest = result.data.items
    .filter((a) => a.source.channel === "psd2")
    .map((a) => a.as_of)
    .sort()
    .at(-1);
  if (!latest) return null;
  const [t, locale] = [
    await getTranslations("psd2"),
    (await getLocale()) as Locale,
  ];
  return (
    <p
      role="status"
      className="bg-warning-soft text-warning flex items-start gap-2 px-6 py-2 text-sm"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {t("notice", { when: formatDateTime(latest, locale) })}{" "}
        <Link
          href="/ayuda/psd2"
          className="group inline-flex items-center gap-1 font-medium underline"
        >
          {t("more")}
          <ArrowRight
            className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
            aria-hidden
          />
        </Link>
      </span>
    </p>
  );
}
