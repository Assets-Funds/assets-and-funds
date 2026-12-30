import { ApiError } from "@/lib/api/errors";
import type { ApiClient } from "@/lib/api/client";
import type { Account, Position } from "@/lib/api/generated";
import {
  zAccountList,
  zConnectionList,
  zDocumentPage,
  zMovementPage,
  zNotificationList,
  zOrderPage,
  zPositionPage,
  zRealizedGainPage,
  zSimulationResult,
  zSummary,
  zWithholdingPage,
} from "@/lib/api/generated/zod.gen";
import accounts from "./fixtures/accounts.json";
import connections from "./fixtures/connections.json";
import documents from "./fixtures/documents.json";
import movements from "./fixtures/movements.json";
import notifications from "./fixtures/notifications.json";
import orders from "./fixtures/orders.json";
import positions from "./fixtures/positions.json";
import realizedGains from "./fixtures/realized-gains.json";
import { mockPerformance } from "./performance";
import { mockPriceHistory } from "./prices";
import { mockProfile } from "./profile";
import { mockSimulation } from "./simulation";
import simulation from "./fixtures/simulation.json";
import summary from "./fixtures/summary.json";
import withholdings from "./fixtures/withholdings.json";

/** Fixtures validated against the generated schemas, as the real client's responses will be. */
export const fixtures = {
  connections: zConnectionList.parse(connections),
  accounts: zAccountList.parse(accounts),
  positions: zPositionPage.parse(positions),
  summary: zSummary.parse(summary),
  notifications: zNotificationList.parse(notifications),
  movements: zMovementPage.parse(movements),
  orders: zOrderPage.parse(orders),
  withholdings: zWithholdingPage.parse(withholdings),
  realizedGains: zRealizedGainPage.parse(realizedGains),
  documents: zDocumentPage.parse(documents),
  simulation: zSimulationResult.parse(simulation),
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
    case "value":
      return Number(p.value_eur.amount);
    case "gain":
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

/** Slices one page out of an already filtered and sorted list, like the backend does. */
function paginate<T>(
  items: readonly T[],
  page = 1,
  pageSize = 50,
): { items: T[]; page: number; page_size: number; total: number } {
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page,
    page_size: pageSize,
    total: items.length,
  };
}

const inRange = (date: string, from?: string | null, to?: string | null) =>
  (!from || date >= from) && (!to || date <= to);

// shortcut: positions and accounts answer one page (page_size is ignored); the fixtures are small. Upgrade when they grow.
export const mockClient: ApiClient = {
  ...mockProfile,

  getDocuments: async (query = {}) => {
    const q = query.q ? norm(query.q) : null;
    const filtered = fixtures.documents.items.filter(
      (d) =>
        (!query.provider || d.provider_id === query.provider) &&
        (!query.kind || d.kind === query.kind) &&
        inRange(d.created_at.slice(0, 10), query.from, query.to) &&
        (!q || [d.id, d.period].some((t) => t && norm(t).includes(q))),
    );
    const sorted = sortBy(
      filtered,
      query.sort ?? "-created_at",
      (d) => d.created_at,
    );
    return paginate(sorted, query.page, query.page_size);
  },

  getMovements: async (query = {}) => {
    const q = query.q ? norm(query.q) : null;
    const filtered = fixtures.movements.items.filter(
      (m) =>
        (!query.provider || m.provider_id === query.provider) &&
        (!query.account || m.account_id === query.account) &&
        (!query.kind || m.kind === query.kind) &&
        inRange(m.booking_date, query.from, query.to) &&
        (!q ||
          [m.concept, m.counterparty].some((t) => t && norm(t).includes(q))),
    );
    const sorted = sortBy(
      filtered,
      query.sort ?? "-booking_date",
      (m, field) =>
        field === "amount" ? Number(m.amount.amount) : m.booking_date,
    );
    return paginate(sorted, query.page, query.page_size);
  },

  getOrders: async (query = {}) => {
    const q = query.q ? norm(query.q) : null;
    const filtered = fixtures.orders.items.filter(
      (o) =>
        (!query.provider || o.provider_id === query.provider) &&
        (!query.status || o.status === query.status) &&
        inRange((o.executed_at ?? "").slice(0, 10), query.from, query.to) &&
        (!q ||
          [o.instrument.name, o.instrument.isin, o.instrument.symbol].some(
            (t) => t && norm(t).includes(q),
          )),
    );
    return paginate(filtered, query.page, query.page_size);
  },

  getWithholdings: async (query = {}) => {
    const filtered = fixtures.withholdings.items.filter(
      (w) =>
        (!query.provider || w.provider_id === query.provider) &&
        inRange(w.date, query.from, query.to),
    );
    // shortcut: yearly totals come from the fixture, not recomputed for the filter
    return {
      ...paginate(filtered, query.page, query.page_size),
      totals_by_year: fixtures.withholdings.totals_by_year,
    };
  },

  getRealizedGains: async (query = {}) => {
    const filtered = fixtures.realizedGains.items.filter(
      (g) =>
        (!query.provider || g.provider_id === query.provider) &&
        inRange(g.date, query.from, query.to),
    );
    // shortcut: yearly totals come from the fixture, not recomputed for the filter
    return {
      ...paginate(filtered, query.page, query.page_size),
      totals_by_year: fixtures.realizedGains.totals_by_year,
    };
  },

  postSimulation: async (input) => mockSimulation(fixtures.simulation, input),
  getSummary: async () => fixtures.summary,
  getNetWorthHistory: async () => ({
    points: mockPerformance(
      fixtures.summary.total_value.amount,
      fixtures.summary.as_of.slice(0, 10),
    ).map((p) => ({
      date: p.date,
      value: { amount: p.value, currency: "EUR" },
    })),
    change: null,
    warnings: [],
  }),
  getInstrumentPrices: async (isin, range) => {
    const held = fixtures.positions.items.find(
      (p) => p.instrument.isin === isin,
    );
    if (!held?.price)
      throw new ApiError({
        kind: "problem",
        status: 404,
        code: "not-found",
        detail: null,
      });
    return mockPriceHistory(
      isin,
      range,
      held.price.amount,
      held.price.currency,
      Date.parse(fixtures.summary.as_of),
    );
  },
  getNotifications: async () => fixtures.notifications,
  getConnections: async () => fixtures.connections,
  // mock: any token is accepted and nothing is kept
  postConnectionSession: async () => ({ outcome: "ok" as const }),

  getAccounts: async (query = {}) => {
    // like the backend: case-insensitive, accent-sensitive, over the account name and the provider id
    const q = query.q?.toLowerCase();
    const items = sortBy(
      fixtures.accounts.items.filter(
        (a) =>
          (!query.provider || a.provider_id === query.provider) &&
          (!q || `${a.name} ${a.provider_id}`.toLowerCase().includes(q)),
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
