import { getLocale, getTranslations } from "next-intl/server";
import { AuthPerformance } from "@/components/finance/auth-performance";
import { Card, CardContent } from "@/components/ui/card";
import type { Locale } from "@/lib/format";

/**
 * Two-column card for sign-in and sign-up (shadcn `login-04`, in the app's own style):
 * form on the left, picture on the right from `md` up.
 *
 * @param title - Page heading.
 * @param subtitle - One line under the heading.
 * @param image - Public path of the side picture; without it the panel plays the sample performance animation.
 * @param children - The form.
 */
export async function AuthCard({
  title,
  subtitle,
  image,
  children,
}: {
  title: string;
  subtitle: string;
  image?: string;
  children: React.ReactNode;
}): Promise<React.JSX.Element> {
  const t = await getTranslations("auth.performance");
  const locale = (await getLocale()) as Locale;
  return (
    <main
      id="main"
      className="bg-muted flex min-h-svh items-center justify-center p-6 md:p-10"
    >
      <Card className="w-full max-w-sm overflow-hidden p-0 md:max-w-4xl">
        <CardContent className="grid p-0 md:grid-cols-2">
          <div className="flex flex-col gap-6 p-6 md:p-8">
            <header className="flex flex-col items-center gap-2 text-center">
              <p className="font-serif text-2xl tracking-tight">
                Assets &amp; Funds
              </p>
              <h1 className="text-xl font-medium">{title}</h1>
              <p className="text-muted-foreground text-sm text-balance">
                {subtitle}
              </p>
            </header>
            {children}
          </div>
          <div
            className={`relative hidden items-center justify-center md:flex ${image ? "bg-muted" : "bg-card border-l"}`}
          >
            {image ? (
              // eslint-disable-next-line @next/next/no-img-element -- static decorative picture
              <img
                src={image}
                alt=""
                className="absolute inset-0 h-full w-full object-cover dark:brightness-[0.2] dark:grayscale"
              />
            ) : (
              <AuthPerformance
                locale={locale}
                series={t("series")}
                sample={t("sample")}
                summary={t.raw("summary")}
              />
            )}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
