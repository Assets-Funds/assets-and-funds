/**
 * Sections of the portfolio page that the navigation links to, as in-page anchors.
 *
 * @param t - Translator of the `portfolio` namespace.
 * @returns The links with their translated label.
 */
export function portfolioSections(
  t: (key: "jump.breakdown" | "jump.positions" | "jump.cash") => string,
): { href: string; label: string }[] {
  return [
    { href: "/cartera#desglose", label: t("jump.breakdown") },
    { href: "/cartera#posiciones", label: t("jump.positions") },
    { href: "/cartera#efectivo", label: t("jump.cash") },
  ];
}
