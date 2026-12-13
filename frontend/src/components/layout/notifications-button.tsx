import { getLocale, getTranslations } from "next-intl/server";
import { getApiClient } from "@/lib/api/client";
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
    getApiClient(),
  ];
  const [list, connections] = await Promise.all([
    api.getNotifications(),
    api.getConnections(),
  ]);
  const names = new Map(
    connections.items.map((c) => [c.provider_id, c.provider_name]),
  );

  const items: NotificationView[] = list.items.map((n) => {
    const provider =
      (n.provider_id && names.get(n.provider_id)) || n.provider_id || "";
    const date = (iso: string | undefined): string =>
      iso ? formatDateTime(iso, locale) : "";
    return {
      id: n.id,
      severity: n.severity,
      severityLabel: t(`severity.${n.severity}`),
      title: t(`${n.code}.title`, { provider }),
      detail: t(`${n.code}.detail`, {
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
      }}
    />
  );
}
