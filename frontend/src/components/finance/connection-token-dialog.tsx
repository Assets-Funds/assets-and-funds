"use client";

import { KeyRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { TokenResult } from "@/app/api/connections/[id]/token/route";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { applyTokenEdit, maskToken } from "@/lib/token-field";

// connections being checked: outside the component, so leaving the page does not forget them
const sending = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
function setSending(id: string, busy: boolean): void {
  if (busy) sending.add(id);
  else sending.delete(id);
  listeners.forEach((l) => l());
}

/**
 * Button and native modal dialog to paste a provider's web token (MyInvestor). `ey…` and
 * `Bearer ey…` are both accepted; the field shows the first five characters and squares for the
 * rest. The token lives in a ref, never in state, storage or logs, and is emptied as soon as
 * the form is sent.
 *
 * Sending closes the dialog at once, so the app stays usable while the provider is read; a toast
 * reports the outcome. A failure toast stays until dismissed and links back to the dialog.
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
    steps: readonly string[];
    note: string;
    field: string;
    submit: string;
    close: string;
    sending: string;
    again: string;
    result: Record<TokenResult, string>;
  };
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useSyncExternalStore(
    subscribe,
    () => sending.has(connectionId),
    () => false,
  );
  const token = useRef("");
  const [masked, setMasked] = useState("");
  const router = useRouter();
  const params = useSearchParams();
  const clear = (): void => {
    token.current = "";
    setMasked("");
  };
  const open = (): void => {
    clear();
    dialog.current?.showModal();
  };

  // the failure toast outlives this page: from elsewhere it comes back with `?token=<id>`
  const asked = params.get("token") === connectionId;
  useEffect(() => {
    if (!asked) return;
    dialog.current?.showModal();
    const url = new URL(window.location.href);
    url.searchParams.delete("token");
    window.history.replaceState(null, "", url);
  }, [asked]);

  // not a transition: React would hold back navigation until it settled
  const send = async (value: string): Promise<void> => {
    setSending(connectionId, true);
    const result: TokenResult | "signedOut" = await fetch(
      `/api/connections/${encodeURIComponent(connectionId)}/token`,
      // manual: a redirect means no session, and following it would post the token again
      {
        method: "POST",
        body: JSON.stringify({ token: value }),
        redirect: "manual",
      },
    )
      .then(async (response) =>
        response.type === "opaqueredirect"
          ? ("signedOut" as const)
          : ((await response.json()) as { result: TokenResult }).result,
      )
      .catch(() => "error" as const);
    setSending(connectionId, false);
    if (result === "signedOut") {
      router.push("/acceso");
      return;
    }
    if (result === "ok") {
      router.refresh();
      toast.add({ type: "success", title: labels.result.ok });
      return;
    }
    const id = toast.add({
      type: "error",
      title: labels.result[result],
      priority: "high",
      timeout: 0,
      actionProps: {
        children: labels.again,
        onClick: () => {
          toast.close(id);
          if (dialog.current) open();
          else router.push(`/?token=${encodeURIComponent(connectionId)}`);
        },
      },
    });
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={highlight ? "default" : "outline"}
        disabled={pending}
        onClick={open}
      >
        <KeyRound aria-hidden />
        {pending ? labels.sending : labels.open}
      </Button>
      <dialog
        ref={dialog}
        aria-label={labels.title}
        className="bg-background text-foreground m-auto w-full max-w-md border p-4 shadow-md backdrop:bg-(--overlay)"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <form
          autoComplete="off"
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const value = token.current;
            clear();
            dialog.current?.close();
            void send(value);
          }}
        >
          <h2 className="font-serif text-xl">{labels.title}</h2>
          <div className="text-muted-foreground flex flex-col gap-2 text-sm">
            <p>{labels.help}</p>
            <ol className="marker:text-foreground flex list-decimal flex-col gap-1.5 pl-5 marker:font-medium">
              {labels.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="text-xs">{labels.note}</p>
          </div>
          <label className="text-muted-foreground flex flex-col gap-1.5 text-xs font-medium tracking-wider uppercase">
            {labels.field}
            <Input
              type="text"
              name="token"
              value={masked}
              onChange={(e) => {
                token.current = applyTokenEdit(
                  token.current,
                  masked,
                  e.currentTarget.value,
                );
                setMasked(maskToken(token.current));
              }}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              data-1p-ignore
              required
              autoFocus
              className="text-foreground text-sm font-normal tracking-normal normal-case"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => dialog.current?.close()}
            >
              {labels.close}
            </Button>
            <Button type="submit">{labels.submit}</Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
