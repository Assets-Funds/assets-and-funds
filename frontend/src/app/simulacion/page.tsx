import type { Metadata } from "next";
import { Suspense } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { SimulationForm } from "@/components/finance/simulation-form";
import {
  SimulationStart,
  SimulationStartSkeleton,
} from "@/components/finance/simulation-start";
import type { Locale } from "@/lib/format";
import { pageTitle } from "@/lib/page-title";
import { getPrivacy } from "@/lib/preferences";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("simulation");
}

/** Projection page: where it starts from, and the form that runs it. */
export default async function SimulationPage(): Promise<React.JSX.Element> {
  const t = await getTranslations("simulation");
  const locale = (await getLocale()) as Locale;
  const { simulation, privacy } = await getMessages();
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 p-6"
    >
      <header className="flex flex-col gap-2">
        <h1 className="page-title">{t("title")}</h1>
        <p className="text-muted-foreground text-sm">{t("intro")}</p>
      </header>
      <Suspense fallback={<SimulationStartSkeleton label={t("loading")} />}>
        <SimulationStart />
      </Suspense>
      <NextIntlClientProvider messages={{ simulation, privacy }}>
        {/* the typed text is in the old language's format: start again on a switch */}
        <SimulationForm
          key={locale}
          locale={locale}
          today={new Date().toISOString().slice(0, 10)}
          privacy={await getPrivacy()}
        />
      </NextIntlClientProvider>
    </main>
  );
}
