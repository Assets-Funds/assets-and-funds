"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, buttonVariants } from "@/components/ui/button";

/** Fallback of any page that fails to render: try again or go back to the overview. */
export default function ErrorPage({
  retry,
}: {
  retry: () => void;
}): React.JSX.Element {
  const t = useTranslations("errorPage");
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-6xl flex-col items-start gap-4 p-6"
    >
      <h1 className="font-serif text-4xl">{t("title")}</h1>
      <p className="text-muted-foreground text-sm">{t("body")}</p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={retry}>{t("retry")}</Button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          {t("home")}
        </Link>
      </div>
    </main>
  );
}
