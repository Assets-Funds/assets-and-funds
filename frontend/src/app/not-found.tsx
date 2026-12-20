import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button";
import { pageTitle } from "@/lib/page-title";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("notFound");
}

/** Unknown address: says so and offers the way back. */
export default async function NotFoundPage(): Promise<React.JSX.Element> {
  const t = await getTranslations("notFound");
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col items-start gap-4 p-6"
    >
      <h1 className="font-serif text-4xl">{t("title")}</h1>
      <p className="text-muted-foreground text-sm">{t("body")}</p>
      <Link href="/" className={buttonVariants()}>
        {t("home")}
      </Link>
    </main>
  );
}
