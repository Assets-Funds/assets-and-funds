"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";

type Labels = {
  name: string;
  email: string;
  subject: string;
  message: string;
  send: string;
  hint: string;
  unconfigured: string;
};

/**
 * Contact form that composes an email in the visitor's mail program (`mailto:`): v1 has no
 * server to send from. Without a destination address the button stays disabled.
 *
 * @param to - Destination address, or `undefined` when none is configured.
 * @param labels - Texts of the fields, the button and the notes.
 */
export function ContactForm({
  to,
  labels,
}: {
  to: string | undefined;
  labels: Labels;
}): React.JSX.Element {
  const [sent, setSent] = useState(false);
  const field = "flex flex-col gap-1.5 text-sm";
  return (
    <form
      className="bg-muted/40 flex flex-col gap-5 p-6 sm:p-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (!to) return;
        const data = new FormData(e.currentTarget);
        const body = `${String(data.get("message"))}\n\n— ${String(data.get("name"))} (${String(data.get("email"))})`;
        window.location.href = `mailto:${to}?subject=${encodeURIComponent(String(data.get("subject")))}&body=${encodeURIComponent(body)}`;
        setSent(true);
      }}
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <label className={field}>
          {labels.name}
          <Input name="name" required autoComplete="name" />
        </label>
        <label className={field}>
          {labels.email}
          <Input name="email" type="email" required autoComplete="email" />
        </label>
      </div>
      <label className={field}>
        {labels.subject}
        <Input name="subject" required />
      </label>
      <label className={field}>
        {labels.message}
        <textarea
          name="message"
          required
          rows={6}
          className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 w-full resize-y border px-2 py-1.5 text-sm outline-none focus-visible:ring-3"
        />
      </label>
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={!to}
          className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:ring-ring inline-flex h-10 items-center gap-2 px-5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send aria-hidden className="size-4" />
          {labels.send}
        </button>
        <p role="status" className="text-muted-foreground text-sm">
          {!to ? labels.unconfigured : sent ? labels.hint : ""}
        </p>
      </div>
    </form>
  );
}
