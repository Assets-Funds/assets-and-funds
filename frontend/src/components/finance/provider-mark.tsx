import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { monogram, providerLogo, providerSite } from "@/lib/providers";

/**
 * Provider name with its logo (local file) or, failing that, a monogram.
 * Links to the provider's website when known; the link opens in a new tab.
 *
 * @param providerId - Provider id from the API.
 * @param name - Display name.
 */
export async function ProviderMark({
  providerId,
  name,
}: {
  providerId: string;
  name: string;
}): Promise<React.JSX.Element> {
  const logo = providerLogo(providerId);
  const site = providerSite(providerId);
  const content = (
    <>
      {logo ? (
        <Image
          src={logo}
          alt=""
          width={24}
          height={24}
          unoptimized
          className="size-6 object-contain"
        />
      ) : (
        <span
          aria-hidden
          className="bg-muted text-muted-foreground flex size-6 shrink-0 items-center justify-center text-[10px] font-semibold"
        >
          {monogram(name)}
        </span>
      )}
      <span>{name}</span>
    </>
  );
  return site ? (
    <a
      href={site}
      target="_blank"
      rel="noopener noreferrer"
      className="text-foreground inline-flex items-center gap-2 no-underline hover:underline"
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
