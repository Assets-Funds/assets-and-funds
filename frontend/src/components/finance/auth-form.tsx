"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export type AuthFormLabels = {
  name: string;
  email: string;
  password: string;
  passwordHint: string;
  submit: string;
  working: string;
  or: string;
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
    <form onSubmit={onSubmit}>
      <FieldGroup>
        {mode === "signUp" && (
          <Field>
            <FieldLabel htmlFor="name">{labels.name}</FieldLabel>
            <Input id="name" name="name" autoComplete="name" required />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="email">{labels.email}</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="user@example.com"
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">{labels.password}</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={
              mode === "signIn" ? "current-password" : "new-password"
            }
            minLength={mode === "signUp" ? 10 : undefined}
            placeholder="••••••••••"
            required
          />
          {mode === "signUp" && (
            <FieldDescription>{labels.passwordHint}</FieldDescription>
          )}
        </Field>
        {error && <FieldError>{labels.errors[error]}</FieldError>}
        <Field>
          <Button type="submit" disabled={pending}>
            {pending ? labels.working : labels.submit}
          </Button>
        </Field>
        <FieldSeparator>{labels.or}</FieldSeparator>
        <Link
          href={switchHref}
          className={buttonVariants({ variant: "outline" })}
        >
          {labels.switchLabel}
        </Link>
      </FieldGroup>
    </form>
  );
}
