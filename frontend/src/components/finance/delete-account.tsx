"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export type DeleteAccountLabels = {
  password: string;
  confirm: string;
  working: string;
  wrongPassword: string;
  generic: string;
};

/**
 * Closes the account: asks for the password, deletes the user (and, through the foreign keys,
 * their data) and goes to the sign-in page.
 *
 * @param labels - Translated texts.
 */
export function DeleteAccount({
  labels,
}: {
  labels: DeleteAccountLabels;
}): React.JSX.Element {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password"));
    setPending(true);
    setError(null);
    const { error: failure } = await authClient.deleteUser({ password });
    if (failure) {
      setPending(false);
      setError(
        failure.code === "INVALID_PASSWORD"
          ? labels.wrongPassword
          : labels.generic,
      );
      return;
    }
    router.replace("/acceso");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="delete-password">{labels.password}</FieldLabel>
        <Input
          id="delete-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </Field>
      {error && <FieldError>{error}</FieldError>}
      <Button type="submit" variant="destructive" disabled={pending}>
        {pending ? labels.working : labels.confirm}
      </Button>
    </form>
  );
}
