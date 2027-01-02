import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { LogOut } from "lucide-react";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { signOut } from "@/app/actions";
import { DeleteAccount } from "@/components/finance/delete-account";
import {
  EstimatesSection,
  EstimatesSkeleton,
} from "@/components/finance/estimates-section";
import { ProfileForm } from "@/components/finance/profile-form";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/lib/auth/session";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("profile");
}

/** Profile page: name, picture, projection data, sign out and closing the account. */
export default async function ProfilePage(): Promise<React.JSX.Element> {
  const [t, tEstimates, session] = [
    await getTranslations("profile"),
    await getTranslations("estimates"),
    await requireSession(),
  ];
  const { user } = session;
  return (
    <main
      id="main"
      // the third row takes what the data needs, so the account stays under the summary
      className="grid w-full max-w-[1160px] grid-cols-[minmax(0,1fr)] gap-8 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-10 lg:px-10 lg:py-8"
    >
      <header className="flex flex-col gap-5 lg:col-start-1 lg:row-start-1">
        <div className="flex flex-col gap-2">
          <h1 className="page-title">{t("title")}</h1>
          <p className="text-muted-foreground max-w-3xl text-sm">
            {t("intro", { email: user.email })}
          </p>
        </div>
        <section className="flex flex-col gap-4">
          <h2 className="font-serif text-2xl">{t("data")}</h2>
          <ProfileForm
            name={user.name}
            image={user.image ?? null}
            labels={{
              name: t("name"),
              save: t("save"),
              saved: t("saved"),
              photo: t("photo"),
              choose: t("choose"),
              change: t("change"),
              remove: t("remove"),
              photoHint: t("photoHint"),
              invalidImage: t("invalidImage"),
              generic: t("generic"),
            }}
          />
        </section>
      </header>
      <Suspense fallback={<EstimatesSkeleton label={tEstimates("loading")} />}>
        <EstimatesSection />
      </Suspense>
      <div className="flex flex-col gap-8 lg:col-start-2 lg:row-start-3">
        <section className="flex flex-col gap-4">
          <h2 className="font-serif text-2xl">{t("session")}</h2>
          <p className="text-muted-foreground text-sm">
            {t("sessionDescription")}
          </p>
          <form action={signOut}>
            <Button type="submit" variant="outline" className="gap-2">
              <LogOut aria-hidden />
              {t("signOut")}
            </Button>
          </form>
        </section>
        <section className="border-destructive/30 flex flex-col gap-4 border p-4 sm:p-6 lg:p-4">
          <h2 className="text-destructive font-serif text-2xl">
            {t("danger")}
          </h2>
          <p className="text-muted-foreground text-sm">
            {t("dangerDescription")}
          </p>
          <DeleteAccount
            labels={{
              password: t("password"),
              confirm: t("confirm"),
              working: t("working"),
              wrongPassword: t("wrongPassword"),
              generic: t("generic"),
            }}
          />
        </section>
      </div>
    </main>
  );
}
