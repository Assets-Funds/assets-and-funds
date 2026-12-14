import Image from "next/image";
import { companyLogo } from "@/lib/instruments";
import { monogram } from "@/lib/providers";

/**
 * Name of a stock with the company logo on its left (a monogram when there is no local logo).
 *
 * @param instrument - The instrument to show.
 */
export function StockName({
  instrument,
  link,
  children,
}: {
  instrument: { name: string; isin: string | null };
  /** Link shown right after the name. */
  link?: React.ReactNode;
  /** Line under the name (ISIN and the like), aligned with it rather than with the logo. */
  children?: React.ReactNode;
}): React.JSX.Element {
  const logo = companyLogo(instrument.isin);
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
        {link}
        {children}
      </span>
    </span>
  );
}
