import {
  ArrowLeftRight,
  FileText,
  LayoutDashboard,
  PieChart,
} from "lucide-react";

const ICONS = {
  "/": LayoutDashboard,
  "/cartera": PieChart,
  "/operaciones": ArrowLeftRight,
  "/documentos": FileText,
} as const;

/**
 * Icon of a main section, so the links are told apart at a glance. It is decorative: the link
 * text names the section.
 *
 * @param href - Route of the section.
 */
export function NavIcon({ href }: { href: string }): React.JSX.Element | null {
  const Icon = (ICONS as Record<string, (typeof ICONS)[keyof typeof ICONS]>)[
    href
  ];
  return Icon ? (
    <Icon aria-hidden strokeWidth={1.5} className="size-5 shrink-0" />
  ) : null;
}
