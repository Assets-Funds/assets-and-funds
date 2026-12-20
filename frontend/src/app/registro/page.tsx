import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/finance/auth-card";
import { AuthForm } from "@/components/finance/auth-form";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("auth", "registerTitle");
}

/** Public page: signUp with email and password. */
export default async function SignUpPage(): Promise<React.JSX.Element> {
  const t = await getTranslations("auth");
  return (
    <AuthCard title={t("registerTitle")} subtitle={t("registerSubtitle")}>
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
          or: t("or"),
          switchLabel: t("toSignIn"),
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
