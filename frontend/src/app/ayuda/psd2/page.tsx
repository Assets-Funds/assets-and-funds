import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

const DIRECTIVE_URL = "https://eur-lex.europa.eu/eli/dir/2015/2366/oj";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("psd2Help");
}

/** Help page behind the PSD2 notice: why such a balance can differ from the bank's. */
export default async function Psd2HelpPage(): Promise<React.JSX.Element> {
  const [t, tp] = [
    await getTranslations("psd2Help"),
    await getTranslations("portfolio"),
  ];
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6"
    >
      <h1 className="font-serif text-4xl">{t("title")}</h1>
      <p>{t("intro")}</p>
      <section className="flex flex-col gap-2">
        <h2 className="font-serif text-2xl">{t("whyTitle")}</h2>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>{t("limit")}</li>
          <li>{t("pending")}</li>
          <li>{t("consent")}</li>
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-serif text-2xl">{t("whatTitle")}</h2>
        <p>{t("what")}</p>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-serif text-2xl">{t("sourcesTitle")}</h2>
        <a
          href={DIRECTIVE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline"
        >
          {t("directive")}
          <span className="sr-only"> ({tp("opensNewTab")})</span>
        </a>
      </section>
      <Link href="/" className="underline">
        {t("back")}
      </Link>
    </main>
  );
}
