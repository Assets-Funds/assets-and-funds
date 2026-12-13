import { Eye, EyeOff, Languages } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { togglePrivacy, toggleLocale } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { getPrivacy } from "@/lib/preferences";
import { NotificationsButton } from "./notifications-button";
import { NavLink } from "./nav-link";
import { ThemeToggle } from "./theme-toggle";

/** Header with privacy, language and theme buttons; below `lg` it also carries the navigation. */
export async function Topbar(): Promise<React.JSX.Element> {
  const [t, locale, privacy] = [
    await getTranslations("header"),
    await getLocale(),
    await getPrivacy(),
  ];
  return (
    <header className="bg-background flex items-center justify-between gap-2 border-b px-4 py-2">
      <nav aria-label={t("navigation")} className="flex gap-1 lg:hidden">
        <NavLink href="/">{t("overview")}</NavLink>
        <NavLink href="/cartera">{t("portfolio")}</NavLink>
        <NavLink href="/operaciones">{t("operations")}</NavLink>
        <NavLink href="/documentos">{t("documents")}</NavLink>
      </nav>
      <div className="ml-auto flex items-center gap-1">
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
