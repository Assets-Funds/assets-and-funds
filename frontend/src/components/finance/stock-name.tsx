import { ExternalLink } from "lucide-react";
import Image from "next/image";
import { companyLogo, yahooFinanceUrl } from "@/lib/instruments";
import { monogram } from "@/lib/providers";

/**
 * Name of a stock with the company logo on its left (a monogram when there is no local logo)
 * and, when possible, a link to Yahoo Finance to check its current price.
 *
 * @param instrument - The instrument to show.
 * @param labels - Accessible text of the link (already says it opens in a new tab).
 */
export function StockName({
  instrument,
  linkLabel,
  children,
}: {
  instrument: { name: string; isin: string | null; symbol: string | null };
  linkLabel: string;
  /** Line under the name (ISIN and the like), aligned with it rather than with the logo. */
  children?: React.ReactNode;
}): React.JSX.Element {
  const logo = companyLogo(instrument.isin);
  const url = yahooFinanceUrl(instrument);
  return (
    <span className="flex items-start gap-3">
      {logo ? (
        <Image
          src={logo}
          alt=""
          width={28}
          height={28}
          unoptimized
          className="size-7 shrink-0 object-contain"
        />
      ) : (
        <span
          aria-hidden
          className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center text-[10px] font-semibold"
        >
          {monogram(instrument.name)}
        </span>
      )}
      <span className="min-w-0">
        {instrument.name}
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${linkLabel}: ${instrument.name}`}
            title={linkLabel}
            className="text-muted-foreground hover:text-primary ml-2 inline-flex align-middle transition-colors duration-150"
          >
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
        {children}
      </span>
    </span>
  );
}
