import { getTranslations } from "next-intl/server";
import { AuthForm } from "@/components/finance/auth-form";

/** Public page: signUp with email and password. */
export default async function SignUpPage(): Promise<React.JSX.Element> {
  const t = await getTranslations("auth");
  return (
    <main
      id="main"
      className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center gap-6 p-6"
    >
      <header className="flex flex-col gap-1">
        <p className="font-serif text-2xl tracking-tight">Assets &amp; Funds</p>
        <h1 className="text-xl font-medium">{t("registerTitle")}</h1>
        <p className="text-muted-foreground text-sm">{t("registerSubtitle")}</p>
      </header>
      <AuthForm
        mode="signUp"
        switchHref="/acceso"
        labels={{
          name: t("name"),
          email: t("email"),
          password: t("password"),
          passwordHint: t("passwordHint"),
          submit: t("signUp"),
          working: t("working"),
          switchLabel: t("toSignIn"),
          errors: {
            invalidCredentials: t("errors.invalidCredentials"),
            userExists: t("errors.userExists"),
            weakPassword: t("errors.weakPassword"),
            generic: t("errors.generic"),
          },
        }}
      />
    </main>
  );
}
