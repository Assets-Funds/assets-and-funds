import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { EyeOff, LayoutDashboard, Layers, Pause, Play } from "lucide-react";
import { AuthPerformance } from "@/components/finance/auth-performance";
import { Logo } from "@/components/layout/logo";
import { FeatureCarousel } from "@/components/finance/feature-carousel";
import type { Locale } from "@/lib/format";

/**
 * Two-column page for sign-in and sign-up (shadcn `login-02`, in the app's own style): form on
 * the left; from `lg` up, the right panel shows the tagline, the sample performance animation and
 * a carousel with the main features. Each column holds its widget at two thirds of the width,
 * 10% away from the divider, so the outer margins stay wider than the gap between both.
 *
 * @param title - Page heading.
 * @param subtitle - One line under the heading.
 * @param animated - Slow gradient behind the form (sign-in only).
 * @param children - The form.
 */
export async function AuthCard({
  title,
  subtitle,
  animated = false,
  children,
}: {
  title: string;
  subtitle: string;
  animated?: boolean;
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const [t, tp, tf, tl, locale] = [
    await getTranslations("auth"),
    await getTranslations("auth.performance"),
    await getTranslations("auth.features"),
    await getTranslations("footer"),
    (await getLocale()) as Locale,
  ];
  const features = (["overview", "portfolio", "privacy"] as const).map(
    (key, i) => ({
      icon: [
        <LayoutDashboard key={key} />,
        <Layers key={key} />,
        <EyeOff key={key} />,
      ][i],
      title: tf(`${key}.title`),
      body: tf(`${key}.body`),
    }),
  );
  return (
    <main id="main" className="grid min-h-svh lg:grid-cols-2">
      <div
        className={`flex flex-col py-6 md:py-10 ${animated ? "login-drift" : ""}`}
      >
        <div className="flex w-full flex-1 flex-col gap-4 px-6 md:px-10 lg:mr-[10%] lg:ml-auto lg:w-2/3 lg:max-w-152 lg:px-0">
          <p className="flex flex-col items-center font-serif text-4xl font-medium tracking-tight lg:items-start">
            <Logo className="size-12" />
            Assets &amp; Funds
          </p>
          <p className="text-muted-foreground text-center text-sm text-balance lg:hidden">
            {t("tagline")}
          </p>
          {/* Solid backdrop, stacked above the drifting gradient. */}
          <div className="bg-background relative z-10 flex flex-1 items-center justify-center">
            <div className="flex w-full max-w-sm flex-col gap-6 px-4">
              <header className="flex flex-col items-center gap-1 text-center">
                <h1 className="text-2xl font-medium">{title}</h1>
                <p className="text-muted-foreground text-base text-balance">
                  {subtitle}
                </p>
              </header>
              {children}
            </div>
          </div>
          {animated && (
            <label className="text-muted-foreground has-focus-visible:outline-ring relative z-10 flex cursor-pointer items-center gap-1.5 self-center text-sm has-focus-visible:outline-2 motion-reduce:hidden">
              <input
                type="checkbox"
                data-drift-pause
                className="peer sr-only"
              />
              <Pause aria-hidden className="size-3.5 peer-checked:hidden" />
              <Play
                aria-hidden
                className="hidden size-3.5 peer-checked:block"
              />
              {t("pauseBackground")}
            </label>
          )}
          <nav
            aria-label={tl("legal")}
            className="text-muted-foreground flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm"
          >
            <Link
              href="/privacidad"
              className="hover:text-foreground underline"
            >
              {tl("privacy")}
            </Link>
            <Link href="/terminos" className="hover:text-foreground underline">
              {tl("terms")}
            </Link>
            <Link href="/contacto" className="hover:text-foreground underline">
              {tl("contact")}
            </Link>
          </nav>
        </div>
      </div>
      <aside className="bg-card hidden flex-col justify-center border-l py-10 lg:flex">
        <div className="mr-auto ml-[10%] flex w-2/3 max-w-152 flex-col gap-8">
          <h2 className="font-serif text-4xl leading-tight text-balance">
            {t("tagline")}
          </h2>
          <AuthPerformance
            locale={locale}
            series={tp("series")}
            sample={tp("sample")}
            summary={tp.raw("summary")}
          />
          <FeatureCarousel
            items={features}
            labels={{
              group: tf("group"),
              pause: tf("pause"),
              play: tf("play"),
            }}
          />
        </div>
      </aside>
    </main>
  );
}
