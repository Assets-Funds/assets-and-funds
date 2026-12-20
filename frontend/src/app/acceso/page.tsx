import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/finance/auth-card";
import { AuthForm } from "@/components/finance/auth-form";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("auth");
}

/** Public page: signIn with email and password. */
export default async function SignInPage(): Promise<React.JSX.Element> {
  const t = await getTranslations("auth");
  return (
    <AuthCard title={t("title")} subtitle={t("subtitle")} animated>
      <AuthForm
        mode="signIn"
        switchHref="/registro"
        labels={{
          name: t("name"),
          email: t("email"),
          password: t("password"),
          passwordHint: t("passwordHint"),
          submit: t("signIn"),
          working: t("working"),
          or: t("or"),
          switchLabel: t("toRegister"),
          errors: {
            invalidCredentials: t("errors.invalidCredentials"),
            userExists: t("errors.userExists"),
            weakPassword: t("errors.weakPassword"),
            generic: t("errors.generic"),
          },
        }}
      />
    </AuthCard>
  );
}
