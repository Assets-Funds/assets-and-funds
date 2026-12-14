import { Building2, CircleDashed, Layers, PieChart } from "lucide-react";

const ICONS = {
  stock: Building2, // a company
  etf: Layers, // a basket of securities traded like a share
  fund: PieChart, // a pooled fund
  other: CircleDashed,
} as const;

/** Product types that have an icon. */
export type Kind = keyof typeof ICONS;

/**
 * Decorative icon of a product type (acciones, ETFs, fondos, otros); the label next to it
 * carries the meaning, so it is hidden from assistive technology.
 *
 * @param kind - Instrument kind; anything unknown falls back to the "other" icon.
 */
export function KindIcon({
  kind,
  className,
}: {
  kind: string;
  className?: string;
}): React.JSX.Element {
  const Icon = ICONS[kind as Kind] ?? ICONS.other; // kind comes from the API: unknown values fall back
  return <Icon aria-hidden strokeWidth={1.5} className={className} />;
}
