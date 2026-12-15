import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import Script from "next/script";
import { getLocale, getTranslations } from "next-intl/server";
import { ThemeProvider } from "next-themes";
import { ThemeSchedule } from "@/components/layout/theme-schedule";
import { Sidebar } from "@/components/layout/sidebar";
import { Footer } from "@/components/layout/footer";
import { Psd2Notice } from "@/components/layout/psd2-notice";
import { Topbar } from "@/components/layout/topbar";
import { getSession } from "@/lib/auth/session";
import { getSidebarCollapsed } from "@/lib/preferences";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
});
const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});
const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Assets & Funds",
  description: "Patrimonio agregado de bancos, neobancos y brokers",
  icons: {
    icon: [
      {
        url: "/brand/logo-light.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/brand/logo-dark.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: dark)",
      },
    ],
  },
};

export default async function RootLayout({
  children,
}: LayoutProps<"/">): Promise<React.JSX.Element> {
  const locale = await getLocale();
  const t = await getTranslations("nav");
  const collapsed = await getSidebarCollapsed();
  const signedIn = (await getSession()) !== null;
  return (
    <html
      lang={locale}
      data-sidebar={collapsed ? "collapsed" : "open"}
      suppressHydrationWarning
      className={`${plexSans.variable} ${plexMono.variable} ${newsreader.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <Script src="/theme-init.js" strategy="beforeInteractive" />
        <ThemeProvider
          attribute="class"
          defaultTheme="auto"
          themes={["light", "dark", "auto"]}
          enableSystem={false}
        >
          <ThemeSchedule />
          <a href="#main" className="sr-only focus:not-sr-only focus:p-2">
            {t("skip")}
          </a>
          {signedIn ? (
            <div className="flex min-h-screen">
              <Sidebar />
              {/* room for the bottom navigation bar below `lg` */}
              <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
                <Topbar />
                <Psd2Notice />
                {children}
                <Footer />
              </div>
            </div>
          ) : (
            children // sign-in and sign-up: no navigation, nothing that reads data
          )}
        </ThemeProvider>
      </body>
    </html>
  );
}
