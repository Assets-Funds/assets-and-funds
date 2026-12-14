"use client";

import { KeyRound } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { updateConnectionToken, type TokenResult } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Button and native modal dialog to paste a provider's web token (MyInvestor). The field is
 * emptied as soon as the form is sent; the token lives only in the input, never in state,
 * storage or logs.
 *
 * @param connectionId - Connection to renew.
 * @param highlight - Primary button, for a connection that needs re-authentication.
 * @param labels - Translated texts, `result` keyed by outcome.
 */
export function ConnectionTokenDialog({
  connectionId,
  highlight,
  labels,
}: {
  connectionId: string;
  highlight: boolean;
  labels: {
    open: string;
    title: string;
    help: string;
    field: string;
    submit: string;
    close: string;
    sending: string;
    result: Record<TokenResult, string>;
  };
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<TokenResult | null>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={highlight ? "default" : "outline"}
        onClick={() => {
          setResult(null);
          dialog.current?.showModal();
        }}
      >
        <KeyRound aria-hidden />
        {labels.open}
      </Button>
      <dialog
        ref={dialog}
        aria-label={labels.title}
        className="bg-background text-foreground m-auto w-full max-w-md border p-4 backdrop:bg-black/50"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <form
          autoComplete="off"
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const field = form.elements.namedItem("token");
            if (!(field instanceof HTMLInputElement)) return;
            const token = field.value;
            form.reset(); // empty before the answer arrives
            start(async () => {
              setResult(await updateConnectionToken(connectionId, token));
            });
          }}
        >
          <h2 className="font-serif text-xl">{labels.title}</h2>
          <p className="text-muted-foreground text-sm">{labels.help}</p>
          <label className="text-muted-foreground flex flex-col gap-1.5 text-xs font-medium tracking-wider uppercase">
            {labels.field}
            <Input
              type="password"
              name="token"
              autoComplete="off"
              spellCheck={false}
              required
              autoFocus
              className="text-foreground text-sm font-normal tracking-normal normal-case"
            />
          </label>
          {result && (
            <p
              role={result === "ok" ? "status" : "alert"}
              className={`text-sm ${result === "ok" ? "text-positive" : "text-negative"}`}
            >
              {labels.result[result]}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => dialog.current?.close()}
            >
              {labels.close}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? labels.sending : labels.submit}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
