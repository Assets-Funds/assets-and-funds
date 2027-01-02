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
import { getPrivacy } from "@/lib/preferences";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("profile");
}

/** Profile page: name, picture, projection data, sign out and closing the account. */
export default async function ProfilePage(): Promise<React.JSX.Element> {
  const [t, tEstimates, session, hidden] = [
    await getTranslations("profile"),
    await getTranslations("estimates"),
    await requireSession(),
    await getPrivacy(),
  ];
  const { user } = session;
  return (
    <main
      id="main"
      // the third row takes what the data needs, so the account stays under the summary
      className="grid w-full max-w-[1160px] grid-cols-[minmax(0,1fr)] gap-8 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-10 lg:px-10 lg:py-8"
    >
      <header className="flex flex-col gap-5 lg:col-start-1 lg:row-start-1">
        <h1 className="page-title">{t("title")}</h1>
        <ProfileForm
          name={user.name}
          image={user.image ?? null}
          email={user.email}
          hidden={hidden}
          labels={{
            name: t("name"),
            rename: t("rename"),
            save: t("save"),
            cancel: t("cancel"),
            saved: t("saved"),
            choose: t("choose"),
            change: t("change"),
            remove: t("remove"),
            invalidImage: t("invalidImage"),
            generic: t("generic"),
          }}
        />
      </header>
      <Suspense fallback={<EstimatesSkeleton label={tEstimates("loading")} />}>
        <EstimatesSection />
      </Suspense>
      <section
        aria-labelledby="account-title"
        className="flex flex-col items-start gap-3 border-t pt-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 lg:col-start-2 lg:row-start-3 lg:flex-col lg:items-start lg:border-t-0 lg:px-5 lg:pt-0"
      >
        <h2
          id="account-title"
          className="text-[13px] font-semibold sm:basis-full lg:basis-auto"
        >
          {t("account")}
        </h2>
        <form action={signOut} className="w-full sm:w-auto lg:w-full">
          <Button type="submit" variant="outline" className="w-full gap-2">
            <LogOut aria-hidden />
            {t("signOut")}
          </Button>
        </form>
        <DeleteAccount
          labels={{
            open: t("danger"),
            description: t("dangerDescription"),
            cancel: t("cancel"),
            password: t("password"),
            confirm: t("confirm"),
            working: t("working"),
            wrongPassword: t("wrongPassword"),
            generic: t("generic"),
          }}
        />
      </section>
    </main>
  );
}
