import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { monogram, providerLogo, providerSite } from "@/lib/providers";

/**
 * Provider name with its logo (local files, one per theme) or, failing that, a monogram.
 * Links to the provider's website when known; the link opens in a new tab.
 *
 * @param providerId - Provider id from the API.
 * @param name - Display name.
 * @param compact - Fits a narrow column: square monogram, name only for screen readers.
 */
export async function ProviderMark({
  providerId,
  name,
  compact = false,
}: {
  providerId: string;
  name: string;
  compact?: boolean;
}): Promise<React.JSX.Element> {
  const logo = providerLogo(providerId);
  const site = providerSite(providerId);
  // never taller than 1.5 times the text it sits next to, whatever the font size around it
  const size = logo
    ? {
        height: `${1.5 * logo.scale}em`,
        width: `${(1.5 * logo.scale * logo.width) / logo.height}em`,
      }
    : undefined;
  const content = (
    <>
      {logo ? (
        <>
          <Image
            src={logo.light}
            alt={name}
            width={logo.width}
            height={logo.height}
            unoptimized
            className="max-w-none shrink-0 dark:hidden"
            style={size}
          />
          <Image
            src={logo.dark}
            alt={name}
            width={logo.width}
            height={logo.height}
            unoptimized
            className="hidden max-w-none shrink-0 dark:block"
            style={size}
          />
        </>
      ) : (
        <span
          aria-hidden
          title={name}
          className={`bg-muted text-muted-foreground flex h-6 shrink-0 items-center justify-center text-[10px] font-semibold tracking-wide ${compact ? "w-6" : "w-18"}`}
        >
          {monogram(name)}
        </span>
      )}
      {logo ? null : (
        <span className={compact ? "sr-only" : undefined}>{name}</span>
      )}
    </>
  );
  return site ? (
    <a
      href={site}
      target="_blank"
      rel="noopener noreferrer"
      className="text-foreground inline-flex min-h-6 min-w-6 items-center justify-center gap-2 no-underline hover:underline"
    >
      {content}
      <span className="sr-only">
        {" "}
        ({await getTranslations("portfolio").then((t) => t("opensNewTab"))})
      </span>
    </a>
  ) : (
    <span className="inline-flex items-center gap-2">{content}</span>
  );
}

/**
 * A provider logo on the left of a row's main text, so a table needs no provider column.
 *
 * @param providerId - Provider id from the API.
 * @param name - Display name.
 * @param children - The row's own text, shown to the right of the logo.
 */
export function ProviderLead({
  providerId,
  name,
  children,
}: {
  providerId: string;
  name: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <span className="flex min-h-6 w-10 shrink-0 items-center sm:w-12">
        <ProviderMark providerId={providerId} name={name} compact />
      </span>
      <span className="min-w-0">{children}</span>
    </div>
  );
}
