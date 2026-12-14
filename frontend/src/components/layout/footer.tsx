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
    <footer className="text-muted-foreground mt-auto flex flex-col items-center justify-between gap-3 px-6 py-6 text-sm sm:flex-row">
      <div className="flex flex-col items-center gap-2 sm:items-start">
        <p>{t("rights")}</p>
        <nav aria-label={t("legal")} className="flex gap-4">
          <Link href="/contacto" className="hover:text-foreground underline">
            {t("contact")}
          </Link>
          <Link href="/terminos" className="hover:text-foreground underline">
            {t("terms")}
          </Link>
        </nav>
      </div>
      <ul className="flex items-center gap-1">
        {LINKS.map(({ key, href, Icon }) => (
          <li key={key}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t(key)}
              className="hover:text-foreground hover:bg-muted focus-visible:ring-ring inline-flex size-9 items-center justify-center transition-colors duration-150 outline-none focus-visible:ring-2"
            >
              <Icon className="size-5" />
            </a>
          </li>
        ))}
      </ul>
    </footer>
  );
}
