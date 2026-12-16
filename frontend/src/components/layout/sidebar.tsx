import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BrandLink } from "./logo";
import { NavLink } from "./nav-link";
import { portfolioSections } from "./portfolio-sections";

/** Fixed navigation for `lg` and up. */
export async function Sidebar(): Promise<React.JSX.Element> {
  const [t, tp] = [
    await getTranslations("header"),
    await getTranslations("portfolio"),
  ];
  return (
    // width animates to 0 from the `data-sidebar` attribute on <html>; `invisible` (switched at the
    // end of the transition) takes the links out of the tab order while it is hidden
    <aside
      id="sidebar"
      className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-screen w-60 shrink-0 self-start overflow-hidden overflow-y-auto border-r transition-[width,visibility] duration-300 ease-in-out in-data-[sidebar=collapsed]:invisible in-data-[sidebar=collapsed]:w-0 in-data-[sidebar=collapsed]:border-r-0 motion-reduce:transition-none lg:block"
    >
      {/* same height as the header, so the separator under the title lines up with its border; 30px
          starts the title where the nav icon shapes do (p-4 + px-3 + the icon's inner margin) */}
      <BrandLink className="h-14 w-60 px-[30px]" />
      <div className="flex w-60 flex-col gap-6 p-4">
        <nav aria-label={t("navigation")} className="flex flex-col gap-1">
          <NavLink href="/">{t("overview")}</NavLink>
          <NavLink href="/cartera">{t("portfolio")}</NavLink>
          {portfolioSections(tp).map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="text-muted-foreground hover:bg-muted hover:text-foreground py-1.5 pr-3 pl-11 text-sm no-underline"
            >
              {s.label}
            </Link>
          ))}
          <NavLink href="/operaciones">{t("operations")}</NavLink>
          <NavLink href="/documentos">{t("documents")}</NavLink>
        </nav>
      </div>
    </aside>
  );
}
