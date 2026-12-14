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
      <div className="text-muted-foreground mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-6 py-8 text-center text-sm">
        <ul className="flex items-center gap-2">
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
        <nav aria-label={t("legal")} className="flex gap-6">
          <Link href="/contacto" className="hover:text-foreground underline">
            {t("contact")}
          </Link>
          <Link href="/terminos" className="hover:text-foreground underline">
            {t("terms")}
          </Link>
        </nav>
        <p>{t("rights")}</p>
      </div>
    </footer>
  );
}
