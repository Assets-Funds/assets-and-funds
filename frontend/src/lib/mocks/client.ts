import type { ApiClient } from "@/lib/api/client";
import type { Account, Position } from "@/lib/api/generated";
import {
  zAccountList,
  zConnectionList,
  zNotificationList,
  zPositionPage,
  zSummary,
} from "@/lib/api/generated/zod.gen";
import accounts from "./fixtures/accounts.json";
import connections from "./fixtures/connections.json";
import notifications from "./fixtures/notifications.json";
import positions from "./fixtures/positions.json";
import summary from "./fixtures/summary.json";

/** Fixtures validated against the generated schemas, as the real client's responses will be. */
export const fixtures = {
  connections: zConnectionList.parse(connections),
  accounts: zAccountList.parse(accounts),
  positions: zPositionPage.parse(positions),
  summary: zSummary.parse(summary),
  notifications: zNotificationList.parse(notifications),
} as const;

const toCents = (amount: string): bigint => BigInt(amount.replace(".", "")); // fixtures always have 2 decimals
const fromCents = (c: bigint): string =>
  `${c / 100n}.${String(c % 100n).padStart(2, "0")}`;

const norm = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

function sortBy<T>(
  items: readonly T[],
  sort: string | null | undefined,
  key: (item: T, field: string) => string | number | undefined,
): T[] {
  if (!sort) return [...items];
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  return [...items].sort((a, b) => {
    const [x, y] = [key(a, field), key(b, field)];
    const r =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x ?? "").localeCompare(String(y ?? ""));
    return desc ? -r : r;
  });
}

const positionKey = (
  p: Position,
  field: string,
): string | number | undefined => {
  switch (field) {
    case "name":
      return p.instrument.name;
    case "provider_id":
      return p.provider_id;
    case "value_eur":
      return Number(p.value_eur.amount);
    case "weight":
      return Number(p.weight);
    case "unrealized_gain":
      return Number(p.unrealized_gain.amount.amount);
  }
};

const accountKey = (a: Account, field: string): string | number | undefined => {
  switch (field) {
    case "name":
      return a.name;
    case "provider_id":
      return a.provider_id;
    case "balance_eur":
      return Number(a.balance_eur.amount);
  }
};

// shortcut: the mock answers one page (page_size is ignored); the fixtures are small. Upgrade when they grow.
export const mockClient: ApiClient = {
  getSummary: async () => fixtures.summary,
  getNotifications: async () => fixtures.notifications,
  getConnections: async () => fixtures.connections,

  getAccounts: async (query = {}) => {
    const q = query.q ? norm(query.q) : null;
    const items = sortBy(
      fixtures.accounts.items.filter(
        (a) =>
          (!query.provider || a.provider_id === query.provider) &&
          (!q || norm(a.name).includes(q)),
      ),
      query.sort,
      accountKey,
    );
    return { items, page: 1, page_size: items.length, total: items.length };
  },

  getPositions: async (query = {}) => {
    const q = query.q ? norm(query.q) : null;
    const filtered = fixtures.positions.items.filter(
      (p) =>
        (!query.provider || p.provider_id === query.provider) &&
        (!query.account || p.account_id === query.account) &&
        (!query.asset_class ||
          p.instrument.asset_class === query.asset_class) &&
        (!q ||
          [p.instrument.name, p.instrument.isin, p.instrument.symbol].some(
            (s) => s && norm(s).includes(q),
          )),
    );
    const subtotals = new Map<
      Position["instrument"]["asset_class"],
      { count: number; cents: bigint }
    >();
    let total = 0n;
    for (const p of filtered) {
      const c = toCents(p.value_eur.amount);
      total += c;
      const s = subtotals.get(p.instrument.asset_class) ?? {
        count: 0,
        cents: 0n,
      };
      subtotals.set(p.instrument.asset_class, {
        count: s.count + 1,
        cents: s.cents + c,
      });
    }
    return {
      items: sortBy(filtered, query.sort, positionKey),
      page: 1,
      page_size: filtered.length,
      total: filtered.length,
      total_value: { amount: fromCents(total), currency: "EUR" },
      subtotals: [...subtotals].map(([asset_class, s]) => ({
        asset_class,
        count: s.count,
        value_eur: { amount: fromCents(s.cents), currency: "EUR" },
      })),
    };
  },
};
