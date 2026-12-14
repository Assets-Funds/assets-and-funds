import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { GithubIcon, LinkedinIcon } from "./brand-icons";

const LINKS = [
  {
    key: "github",
    href: "https://github.com/andreshere00",
    Icon: GithubIcon,
  },
  {
    key: "linkedin",
    href: "https://www.linkedin.com/in/andres-herencia",
    Icon: LinkedinIcon,
  },
] as const;

/** Page footer: copyright line and links to the author's GitHub and LinkedIn. */
export async function Footer(): Promise<React.JSX.Element> {
  const t = await getTranslations("footer");
  return (
    <footer className="bg-muted/40 border-border mt-auto border-t">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-2 px-6 py-5 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <nav aria-label={t("legal")} className="flex gap-5 text-sm">
            <Link href="/contacto" className="hover:underline">
              {t("contact")}
            </Link>
            <Link href="/privacidad" className="hover:underline">
              {t("privacy")}
            </Link>
            <Link href="/terminos" className="hover:underline">
              {t("terms")}
            </Link>
          </nav>
          <ul className="text-muted-foreground flex items-center gap-1">
            {LINKS.map(({ key, href, Icon }) => (
              <li key={key}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t(key)}
                  className="hover:text-foreground hover:bg-muted focus-visible:ring-ring inline-flex size-10 items-center justify-center transition-colors duration-150 outline-none focus-visible:ring-2"
                >
                  <Icon className="size-5" />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-muted-foreground text-sm">{t("rights")}</p>
      </div>
    </footer>
  );
}
