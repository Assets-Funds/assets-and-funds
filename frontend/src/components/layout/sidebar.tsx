import { getTranslations } from "next-intl/server";
import { NavLink } from "./nav-link";

/** Fixed navigation for `lg` and up. */
export async function Sidebar(): Promise<React.JSX.Element> {
  const t = await getTranslations("header");
  return (
    // width animates to 0 from the `data-sidebar` attribute on <html>; `invisible` (switched at the
    // end of the transition) takes the links out of the tab order while it is hidden
    <aside
      id="sidebar"
      className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-screen w-60 shrink-0 self-start overflow-hidden overflow-y-auto border-r transition-[width,visibility] duration-300 ease-in-out in-data-[sidebar=collapsed]:invisible in-data-[sidebar=collapsed]:w-0 in-data-[sidebar=collapsed]:border-r-0 motion-reduce:transition-none lg:block"
    >
      <div className="flex w-60 flex-col gap-6 p-4">
        <p className="font-serif text-2xl">Assets &amp; Funds</p>
        <nav aria-label={t("navigation")} className="flex flex-col gap-1">
          <NavLink href="/">{t("overview")}</NavLink>
          <NavLink href="/cartera">{t("portfolio")}</NavLink>
          <NavLink href="/operaciones">{t("operations")}</NavLink>
          <NavLink href="/documentos">{t("documents")}</NavLink>
        </nav>
      </div>
    </aside>
  );
}
