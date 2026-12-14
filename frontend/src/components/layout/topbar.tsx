import Link from "next/link";
import { Eye, EyeOff, Languages, LogOut } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { signOut, togglePrivacy, toggleLocale } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { getPrivacy, getSidebarCollapsed } from "@/lib/preferences";
import { SearchDialog } from "./search-dialog";
import { NotificationsButton } from "./notifications-button";
import { MobileNav } from "./mobile-nav";
import { portfolioSections } from "./portfolio-sections";
import { SidebarToggle } from "./sidebar-toggle";
import { SettingsMenu } from "./settings-menu";
import { ThemeToggle } from "./theme-toggle";

/** Header with search, notifications and a settings menu (privacy, language, theme); below `lg` it also carries the navigation. */
export async function Topbar(): Promise<React.JSX.Element> {
  const [t, tp, ts, privacy, collapsed] = [
    await getTranslations("header"),
    await getTranslations("portfolio"),
    await getTranslations("search"),
    await getPrivacy(),
    await getSidebarCollapsed(),
  ];
  return (
    <header className="bg-background sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b px-4">
      <SidebarToggle
        initialCollapsed={collapsed}
        labels={{ hide: t("hideSidebar"), show: t("showSidebar") }}
      />
      <MobileNav
        items={[
          { href: "/", label: t("overview") },
          {
            href: "/cartera",
            label: t("portfolio"),
            sub: portfolioSections(tp),
          },
          { href: "/operaciones", label: t("operations") },
          { href: "/documentos", label: t("documents") },
        ]}
        labels={{
          open: t("openMenu"),
          close: t("closeMenu"),
          navigation: t("navigation"),
        }}
      />
      {/* the full name lives in the sidebar; the short mark takes over where the sidebar is not shown */}
      <Link
        href="/"
        aria-label="Assets & Funds"
        className="font-serif text-xl leading-none tracking-tight no-underline lg:hidden lg:in-data-[sidebar=collapsed]:block"
      >
        A&amp;F
      </Link>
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
        <SettingsMenu label={t("settings")}>
          <form action={togglePrivacy}>
            <Button
              type="submit"
              variant="ghost"
              className="h-10 w-full justify-start gap-3 px-3"
            >
              {/* icon and text name the action, not the current state */}
              {privacy ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
              {privacy ? t("privacyShow") : t("privacy")}
            </Button>
          </form>
          <form action={toggleLocale}>
            <Button
              type="submit"
              variant="ghost"
              className="h-10 w-full justify-start gap-3 px-3"
            >
              <Languages aria-hidden />
              {t("language")}
            </Button>
          </form>
          <ThemeToggle
            labels={{ light: t("themeLight"), dark: t("themeDark") }}
          />
          <form action={signOut}>
            <Button
              type="submit"
              variant="ghost"
              className="h-10 w-full justify-start gap-3 px-3"
            >
              <LogOut aria-hidden />
              {t("signOut")}
            </Button>
          </form>
        </SettingsMenu>
      </div>
    </header>
  );
}
