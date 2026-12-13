import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import { getLocale, getTranslations } from "next-intl/server";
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
};

export default async function RootLayout({
  children,
}: LayoutProps<"/">): Promise<React.JSX.Element> {
  const locale = await getLocale();
  const t = await getTranslations("nav");
  return (
    <html
      lang={locale}
      className={`${plexSans.variable} ${plexMono.variable} ${newsreader.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:p-2">
          {t("skip")}
        </a>
        {children}
      </body>
    </html>
  );
}
