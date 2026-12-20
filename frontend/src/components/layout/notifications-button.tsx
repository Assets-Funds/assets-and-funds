import { BellOff } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api/client";
import { providerNameEntries } from "@/lib/providers";
import { attempt } from "@/lib/api/errors";
import { formatDateTime, type Locale } from "@/lib/format";
import {
  NotificationsPanel,
  type NotificationView,
} from "./notifications-panel";

/** CLI command that fixes each alert (v1 cannot write from the web). */
const COMMANDS = {
  "needs-reauth": "aaf connections reauth",
  "consent-expiring": "aaf connections reauth",
  "stale-data": "aaf sync",
  "connection-error": "aaf connections list",
  "balance-mismatch": null,
} as const;

/** Fetches the alerts on the server, translates them and hands them to the client panel. */
export async function NotificationsButton(): Promise<React.JSX.Element> {
  const [t, locale, api] = [
    await getTranslations("notifications"),
    (await getLocale()) as Locale,
    await getApiClient(),
  ];
  const result = await attempt(
    Promise.all([api.getNotifications(), api.getConnections()]),
  );
  if (!result.ok) {
    // the header must survive a failing backend: a disabled bell that says why
    const label = (await getTranslations("apiError"))("unavailable");
    return (
      <Button
        variant="ghost"
        size="icon"
        disabled
        aria-label={label}
        title={label}
      >
        <BellOff aria-hidden />
      </Button>
    );
  }
  const [list, connections] = result.data;
  const names = new Map(providerNameEntries(connections.items));

  const items: NotificationView[] = list.items.map((n) => {
    const provider =
      (n.provider_id && names.get(n.provider_id)) || n.provider_id || "";
    const date = (iso: string | undefined): string =>
      iso ? formatDateTime(iso, locale) : "";
    // only the private APIs can be renewed from the app, with a token on the provider card
    const token =
      n.code === "needs-reauth" &&
      connections.items.some(
        (c) => c.provider_id === n.provider_id && c.channel === "private-api",
      );
    return {
      id: n.id,
      href: n.provider_id ? `/#entidad-${n.provider_id}` : null,
      severity: n.severity,
      severityLabel: t(`severity.${n.severity}`),
      title: t(`${n.code}.title`, { provider }),
      detail: t(token ? "needs-reauth.token" : `${n.code}.detail`, {
        provider,
        expires: date(n.params.expires_at),
        last: date(n.params.last_success_at),
      }),
      command: COMMANDS[n.code],
      createdAt: n.created_at,
      when: formatDateTime(n.created_at, locale),
    };
  });

  return (
    <NotificationsPanel
      items={items}
      labels={{
        button: t("button"),
        title: t("title"),
        empty: t("empty"),
        copy: t("copy"),
        copied: t("copied"),
        unread: t("unread"),
        command: t("command"),
        view: t("view"),
      }}
    />
  );
}
