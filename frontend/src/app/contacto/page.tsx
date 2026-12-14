import { ArrowUpRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { GithubIcon, LinkedinIcon } from "@/components/layout/brand-icons";

const CHANNELS = [
  {
    key: "linkedin",
    href: "https://www.linkedin.com/in/andres-herencia",
    handle: "in/andres-herencia",
    Icon: LinkedinIcon,
  },
  {
    key: "github",
    href: "https://github.com/andreshere00",
    handle: "@andreshere00",
    Icon: GithubIcon,
  },
] as const;

/** Contact page: where to reach the author, as one card per channel. */
export default async function ContactPage(): Promise<React.JSX.Element> {
  const [t, tp] = [
    await getTranslations("contact"),
    await getTranslations("portfolio"),
  ];
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-4xl flex-col gap-10 p-6"
    >
      <header className="bg-muted/40 flex flex-col gap-3 px-8 py-12">
        <p className="text-primary text-xs font-medium tracking-wider uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="font-serif text-4xl sm:text-5xl">{t("title")}</h1>
        <p className="text-muted-foreground max-w-3xl text-base text-balance">
          {t("intro")}
        </p>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {CHANNELS.map(({ key, href, handle, Icon }) => (
          <li key={key}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="group bg-muted/40 hover:bg-muted focus-visible:ring-ring flex h-full flex-col gap-4 p-6 no-underline transition-colors duration-150 outline-none focus-visible:ring-2"
            >
              <span className="flex items-center justify-between">
                <span className="bg-primary/15 text-primary inline-flex size-12 items-center justify-center">
                  <Icon className="size-6" />
                </span>
                <ArrowUpRight
                  aria-hidden
                  className="text-muted-foreground group-hover:text-foreground size-5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                />
              </span>
              <span className="flex flex-col gap-1">
                <span className="font-serif text-2xl">{t(`${key}.name`)}</span>
                <span className="text-muted-foreground text-sm">{handle}</span>
              </span>
              <span className="text-sm">{t(`${key}.text`)}</span>
              <span className="sr-only">({tp("opensNewTab")})</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-sm">{t("note")}</p>
    </main>
  );
}
