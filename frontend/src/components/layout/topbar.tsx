import Link from "next/link";
import { Eye, EyeOff, Languages, LogOut, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { signOut, togglePrivacy, toggleLocale } from "@/app/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { UserAvatar } from "@/components/finance/user-avatar";
import { getSession } from "@/lib/auth/session";
import { getPrivacy, getSidebarCollapsed } from "@/lib/preferences";
import { SearchDialog } from "./search-dialog";
import { NotificationsButton } from "./notifications-button";
import { MobileNav } from "./mobile-nav";
import { Logo } from "./logo";
import { SidebarToggle } from "./sidebar-toggle";
import { SettingsMenu } from "./settings-menu";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

/** Header with search, notifications, privacy mode and a settings menu (language, theme); below `lg` the navigation is a bar at the bottom. */
export async function Topbar(): Promise<React.JSX.Element> {
  const [t, ts, privacy, collapsed, session] = [
    await getTranslations("header"),
    await getTranslations("search"),
    await getPrivacy(),
    await getSidebarCollapsed(),
    await getSession(),
  ];
  const user = session?.user;
  return (
    <header className="bg-background sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b px-4">
      <SidebarToggle
        initialCollapsed={collapsed}
        labels={{ hide: t("hideSidebar"), show: t("showSidebar") }}
      />
      <MobileNav
        items={[
          { href: "/", label: t("overview") },
          { href: "/cartera", label: t("portfolio") },
          { href: "/operaciones", label: t("operations") },
          { href: "/documentos", label: t("documents") },
        ]}
        label={t("navigation")}
      />
      {/* the title lives in the sidebar; it shows here when the sidebar does not */}
      <Link href="/" className="flex items-center gap-2">
        <Logo className="size-[calc(3.5rem-1px)]" />
        <span className="font-serif text-xl leading-none tracking-tight whitespace-nowrap max-sm:sr-only lg:in-data-[sidebar=open]:sr-only">
          Assets &amp; Funds
        </span>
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
        <form action={togglePrivacy}>
          {/* icon and label name the action, not the current state */}
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            aria-label={privacy ? t("privacyShow") : t("privacy")}
            title={privacy ? t("privacyShow") : t("privacy")}
          >
            {privacy ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
          </Button>
        </form>
        <SettingsMenu label={t("settings")}>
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
        </SettingsMenu>
        {user && (
          <>
            <div aria-hidden className="bg-border mx-1 h-6 w-px" />
            <UserMenu
              label={t("account")}
              avatar={<UserAvatar name={user.name} image={user.image} />}
            >
              <div className="flex flex-col px-3 py-2">
                <span className="truncate text-sm font-medium">
                  {user.name}
                </span>
                <span className="text-muted-foreground truncate text-xs">
                  {user.email}
                </span>
              </div>
              <Link
                href="/perfil"
                className={`${buttonVariants({ variant: "ghost" })} h-10 w-full justify-start gap-3 px-3 no-underline`}
              >
                <UserRound aria-hidden />
                {t("profile")}
              </Link>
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
            </UserMenu>
          </>
        )}
      </div>
    </header>
  );
}
