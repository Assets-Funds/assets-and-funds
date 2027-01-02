"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth/client";

export type DeleteAccountLabels = {
  open: string;
  description: string;
  cancel: string;
  password: string;
  confirm: string;
  working: string;
  wrongPassword: string;
  generic: string;
};

/**
 * Closes the account. A quiet link opens the box that warns, asks for the password, deletes the
 * user (and, through the foreign keys, their data) and goes to the sign-in page.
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
  const [open, setOpen] = useState(false);
  const link = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // the element to focus is only visible once the box has changed
  function show(): void {
    flushSync(() => setOpen(true));
    field.current?.focus();
  }

  function hide(form: HTMLFormElement | null): void {
    // the password does not stay behind
    form?.reset();
    flushSync(() => {
      setOpen(false);
      setError(null);
    });
    link.current?.focus();
  }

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
    <>
      <button
        ref={link}
        type="button"
        hidden={open}
        aria-expanded={open}
        aria-controls="close-account"
        onClick={show}
        className="text-destructive-text focus-ring w-fit text-sm underline underline-offset-4"
      >
        {labels.open}
      </button>
      <form
        id="close-account"
        hidden={!open}
        onSubmit={onSubmit}
        className="border-destructive/40 bg-destructive-soft flex w-full flex-col gap-3 border p-3.5 sm:max-w-[420px]"
      >
        <p className="text-sm">{labels.description}</p>
        <Field>
          <FieldLabel htmlFor="delete-password">{labels.password}</FieldLabel>
          <Input
            ref={field}
            id="delete-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <Button
          type="submit"
          variant="destructive"
          disabled={pending}
          className="h-auto min-h-8 whitespace-normal"
        >
          {pending ? labels.working : labels.confirm}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={(e) => hide(e.currentTarget.form)}
        >
          {labels.cancel}
        </Button>
      </form>
    </>
  );
}
