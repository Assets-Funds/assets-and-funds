import { getTranslations } from "next-intl/server";
import { NavLink } from "./nav-link";

/** Fixed navigation for `lg` and up. */
export async function Sidebar(): Promise<React.JSX.Element> {
  const t = await getTranslations("header");
  return (
    <aside className="bg-sidebar text-sidebar-foreground hidden w-60 shrink-0 flex-col gap-6 border-r p-4 lg:flex">
      <p className="font-serif text-2xl">Assets &amp; Funds</p>
      <nav aria-label={t("navigation")} className="flex flex-col gap-1">
        <NavLink href="/">{t("overview")}</NavLink>
        <NavLink href="/cartera">{t("portfolio")}</NavLink>
        <NavLink href="/operaciones">{t("operations")}</NavLink>
        <NavLink href="/documentos">{t("documents")}</NavLink>
      </nav>
    </aside>
  );
}
