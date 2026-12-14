import Link from "next/link";
import { Eye, EyeOff, Languages } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { togglePrivacy, toggleLocale } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { getPrivacy, getSidebarCollapsed } from "@/lib/preferences";
import { SearchDialog } from "./search-dialog";
import { NotificationsButton } from "./notifications-button";
import { MobileNav } from "./mobile-nav";
import { SidebarToggle } from "./sidebar-toggle";
import { ThemeToggle } from "./theme-toggle";

/** Header with privacy, language and theme buttons; below `lg` it also carries the navigation. */
export async function Topbar(): Promise<React.JSX.Element> {
  const [t, ts, locale, privacy, collapsed] = [
    await getTranslations("header"),
    await getTranslations("search"),
    await getLocale(),
    await getPrivacy(),
    await getSidebarCollapsed(),
  ];
  return (
    <header className="bg-background relative flex items-center justify-between gap-2 border-b px-4 py-2">
      <SidebarToggle
        initialCollapsed={collapsed}
        labels={{ hide: t("hideSidebar"), show: t("showSidebar") }}
      />
      {/* the full name lives in the sidebar; the short mark takes over where the sidebar is not shown */}
      <Link
        href="/"
        aria-label="Assets & Funds"
        className="font-serif text-xl tracking-tight no-underline lg:hidden lg:in-data-[sidebar=collapsed]:block"
      >
        A&amp;F
      </Link>
      <MobileNav
        items={[
          { href: "/", label: t("overview") },
          { href: "/cartera", label: t("portfolio") },
          { href: "/operaciones", label: t("operations") },
          { href: "/documentos", label: t("documents") },
        ]}
        labels={{
          open: t("openMenu"),
          close: t("closeMenu"),
          navigation: t("navigation"),
        }}
      />
      <div className="ml-auto flex items-center gap-1">
        <SearchDialog
          labels={{
            open: ts("dialog.open"),
            field: ts("field"),
            placeholder: ts("placeholder"),
            submit: ts("submit"),
            close: ts("dialog.close"),
          }}
        />
        <NotificationsButton />
        <form action={togglePrivacy}>
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            aria-pressed={privacy}
            aria-label={t("privacy")}
          >
            {privacy ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        </form>
        <form action={toggleLocale}>
          <Button type="submit" variant="ghost" aria-label={t("language")}>
            <Languages aria-hidden />
            {locale === "es-ES" ? "ES" : "EN"}
          </Button>
        </form>
        <ThemeToggle label={t("theme")} />
      </div>
    </header>
  );
}
