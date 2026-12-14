import Link from "next/link";
import { getTranslations } from "next-intl/server";

/**
 * Legal document as numbered sections with an index. Texts live under the `ns` namespace of the
 * messages: `eyebrow`, `title`, `intro`, `updated`, `index`, `questions`, `contactLink` and one
 * `sections.<key>.{title,text}` per section.
 *
 * @param ns - Messages namespace of the document.
 * @param sections - Section keys, in order.
 */
export async function LegalPage({
  ns,
  sections,
}: {
  ns: string;
  sections: readonly string[];
}): Promise<React.JSX.Element> {
  const t = await getTranslations(ns);
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-5xl flex-col gap-10 p-6"
    >
      <header className="bg-muted/40 flex flex-col gap-3 px-8 py-12">
        <p className="text-primary text-xs font-medium tracking-wider uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="font-serif text-4xl sm:text-5xl">{t("title")}</h1>
        <p className="text-muted-foreground max-w-3xl text-base text-balance">
          {t("intro")}
        </p>
        <p className="text-muted-foreground text-sm">{t("updated")}</p>
      </header>
      <div className="grid gap-8 lg:grid-cols-[14rem_1fr]">
        <nav
          aria-label={t("index")}
          className="lg:sticky lg:top-20 lg:self-start"
        >
          <p className="text-muted-foreground mb-3 text-xs font-medium tracking-wider uppercase">
            {t("index")}
          </p>
          <ol className="flex flex-col gap-1 text-sm">
            {sections.map((s, i) => (
              <li key={s}>
                <a
                  href={`#${s}`}
                  className="hover:bg-muted flex gap-2 px-2 py-1.5 no-underline"
                >
                  <span className="text-primary tabular-nums">{i + 1}.</span>
                  {t(`sections.${s}.title`)}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex flex-col gap-4">
          {sections.map((s, i) => (
            <section
              key={s}
              id={s}
              className="bg-muted/40 flex scroll-mt-20 gap-5 p-6"
            >
              <span
                aria-hidden
                className="bg-primary/15 text-primary inline-flex size-10 shrink-0 items-center justify-center font-serif text-xl"
              >
                {i + 1}
              </span>
              <div className="flex flex-col gap-2">
                <h2 className="font-serif text-2xl">
                  {t(`sections.${s}.title`)}
                </h2>
                <p>{t(`sections.${s}.text`)}</p>
              </div>
            </section>
          ))}
          <p className="text-muted-foreground text-sm">
            {t("questions")}{" "}
            <Link href="/contacto" className="underline">
              {t("contactLink")}
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
