"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { CopyIsin } from "@/components/finance/copy-isin";

const Body = z.object({ iban: z.string() });

/**
 * Full IBAN of an account, fetched from the server when the details open. In privacy mode, or
 * when the server has no IBAN for the provider, only the masked last four are shown and copied.
 *
 * @param providerId - Provider whose IBAN is asked for.
 * @param masked - Last four, already prepared by the caller (`•••• 1234`).
 * @param last4 - What to copy when the full IBAN is not available.
 * @param hidden - Privacy mode: never ask for the full IBAN.
 * @param labels - Accessible names of the copy button and its confirmation.
 */
export function AccountIban({
  providerId,
  masked,
  last4,
  hidden,
  labels,
}: {
  providerId: string;
  masked: string;
  last4: string;
  hidden: boolean;
  labels: { copy: string; copied: string };
}): React.JSX.Element {
  const [iban, setIban] = useState<string | null>(null);
  useEffect(() => {
    if (hidden) return;
    const ctl = new AbortController();
    fetch(`/api/iban/${encodeURIComponent(providerId)}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        const parsed = Body.safeParse(b);
        setIban(parsed.success ? parsed.data.iban : null);
      })
      .catch(() => setIban(null));
    return () => ctl.abort();
  }, [providerId, hidden]);
  const full = hidden ? null : iban;
  return (
    <CopyIsin
      value={full ? full.replace(/(.{4})(?=.)/g, "$1 ") : masked}
      text={full ?? last4}
      labels={labels}
    />
  );
}
