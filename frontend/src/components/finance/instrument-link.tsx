import { ExternalLink } from "lucide-react";

/**
 * Icon link from an instrument to an external page about it.
 *
 * @param url - Where it goes.
 * @param label - What it opens (already says it opens in a new tab).
 * @param name - Instrument name, added to the accessible text to tell the links of a table apart.
 */
export function InstrumentLink({
  url,
  label,
  name,
}: {
  url: string;
  label: string;
  name: string;
}): React.JSX.Element {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label}: ${name}`}
      title={label}
      className="text-muted-foreground hover:text-primary ml-1 inline-flex size-6 items-center justify-center align-middle transition-colors duration-150"
    >
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}
