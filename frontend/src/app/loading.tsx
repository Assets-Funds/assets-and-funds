import { getTranslations } from "next-intl/server";
import { getSession } from "@/lib/auth/session";
import { Skeleton } from "@/components/ui/skeleton";
import { SpinnerSquares } from "@/components/ui/spinner-squares";

const TILES = 4;
const ROWS = 6;

/**
 * Shown while a page streams in: a spinner beside the outline of a page (title, figures, a
 * table).
 */
export default async function Loading(): Promise<React.JSX.Element> {
  // the sign-in pages have no page outline to stand in for
  if ((await getSession()) === null) return <></>;
  const t = await getTranslations("nav");
  return (
    <main
      id="main"
      aria-busy
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6"
    >
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-10 w-56" />
        <SpinnerSquares
          label={t("loading")}
          className="text-muted-foreground"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: TILES }, (_, i) => (
          <div key={i} className="flex flex-col gap-3 border p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-32" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-4 border p-6">
        <Skeleton className="h-7 w-40" />
        {Array.from({ length: ROWS }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    </main>
  );
}
