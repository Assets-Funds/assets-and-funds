import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/skeleton";
import { SpinnerSquares } from "@/components/ui/spinner-squares";

const TILES = 4;
const ROWS = 6;

/**
 * Shown while a page streams in: a centred spinner over the outline of a page (title, figures, a
 * table).
 */
export default async function Loading(): Promise<React.JSX.Element> {
  const t = await getTranslations("nav");
  return (
    <main
      id="main"
      aria-busy
      className="relative mx-auto flex w-full max-w-6xl flex-col gap-6 p-6"
    >
      {/* centred over the skeleton, so the eye lands on it */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <SpinnerSquares
          label={t("loading")}
          className="text-muted-foreground"
        />
      </div>
      <Skeleton className="h-10 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
