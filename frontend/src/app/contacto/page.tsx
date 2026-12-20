import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { ContactForm } from "@/components/finance/contact-form";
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

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("contact");
}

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
      <ContactForm
        to={process.env.CONTACT_EMAIL}
        labels={{
          name: t("form.name"),
          email: t("form.email"),
          subject: t("form.subject"),
          message: t("form.message"),
          send: t("form.send"),
          hint: t("form.hint"),
          unconfigured: t("form.unconfigured"),
        }}
      />
      <section aria-labelledby="other-channels" className="flex flex-col gap-3">
        <h2 id="other-channels" className="text-muted-foreground text-sm">
          {t("otherChannels")}
        </h2>
        <ul className="flex flex-wrap gap-3">
          {CHANNELS.map(({ key, href, handle, Icon }) => (
            <li key={key}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-muted/40 hover:bg-muted focus-visible:ring-ring flex items-center gap-3 px-4 py-3 text-sm no-underline transition-colors duration-150 outline-none focus-visible:ring-2"
              >
                <Icon className="size-5" />
                <span>
                  <span className="font-medium">{t(`${key}.name`)}</span>
                  <span className="text-muted-foreground ml-2">{handle}</span>
                </span>
                <span className="sr-only">({tp("opensNewTab")})</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-muted-foreground text-sm">{t("note")}</p>
    </main>
  );
}
