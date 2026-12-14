"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export type AuthFormLabels = {
  name: string;
  email: string;
  password: string;
  passwordHint: string;
  submit: string;
  working: string;
  switchLabel: string;
  errors: Record<
    "invalidCredentials" | "userExists" | "weakPassword" | "generic",
    string
  >;
};

/** Maps a Better Auth error code to the key of the translated message. */
export function errorKey(
  code: string | undefined,
): keyof AuthFormLabels["errors"] {
  if (code === "INVALID_EMAIL_OR_PASSWORD") return "invalidCredentials";
  if (
    code === "USER_ALREADY_EXISTS" ||
    code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
  )
    return "userExists";
  if (code === "PASSWORD_TOO_SHORT") return "weakPassword";
  return "generic";
}

/**
 * Email and password form for sign-in and sign-up. On success it goes to the overview.
 *
 * @param mode - `signIn` or `signUp` (the latter also asks for a name).
 * @param switchHref - Page of the other mode.
 * @param labels - Translated texts, including one message per error.
 */
export function AuthForm({
  mode,
  switchHref,
  labels,
}: {
  mode: "signIn" | "signUp";
  switchHref: string;
  labels: AuthFormLabels;
}): React.JSX.Element {
  const router = useRouter();
  const [error, setError] = useState<keyof AuthFormLabels["errors"] | null>(
    null,
  );
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setPending(true);
    setError(null);
    const { error: failure } =
      mode === "signIn"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({
            email,
            password,
            name: String(form.get("name")),
          });
    if (failure) {
      setError(errorKey(failure.code));
      setPending(false);
      return;
    }
    router.replace("/");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {mode === "signUp" && (
        <label className="flex flex-col gap-1 text-sm">
          {labels.name}
          <Input name="name" autoComplete="name" required />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {labels.email}
        <Input name="email" type="email" autoComplete="email" required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {labels.password}
        <Input
          name="password"
          type="password"
          autoComplete={mode === "signIn" ? "current-password" : "new-password"}
          minLength={mode === "signUp" ? 10 : undefined}
          required
        />
        {mode === "signUp" && (
          <span className="text-muted-foreground text-xs">
            {labels.passwordHint}
          </span>
        )}
      </label>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{labels.errors[error]}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? labels.working : labels.submit}
      </Button>
      <Link href={switchHref} className="text-center text-sm">
        {labels.switchLabel}
      </Link>
    </form>
  );
}
