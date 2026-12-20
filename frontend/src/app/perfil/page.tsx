import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { LogOut } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { signOut } from "@/app/actions";
import { DeleteAccount } from "@/components/finance/delete-account";
import { ProfileForm } from "@/components/finance/profile-form";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/lib/auth/session";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("profile");
}

/** Profile page: name, picture, sign out and closing the account. */
export default async function ProfilePage(): Promise<React.JSX.Element> {
  const [t, session] = [
    await getTranslations("profile"),
    await requireSession(),
  ];
  const { user } = session;
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-3xl flex-col gap-10 p-6"
    >
      <header className="bg-muted/40 flex flex-col gap-3 px-8 py-12">
        <p className="text-primary text-xs font-medium tracking-wider uppercase">
          {t("eyebrow")}
        </p>
        <h1 className="font-serif text-4xl sm:text-5xl">{t("title")}</h1>
        <p className="text-muted-foreground max-w-3xl text-base text-balance">
          {t("intro", { email: user.email })}
        </p>
      </header>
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
      <section className="border-destructive/30 flex flex-col gap-4 border p-6">
        <h2 className="text-destructive font-serif text-2xl">{t("danger")}</h2>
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
    </main>
  );
}
