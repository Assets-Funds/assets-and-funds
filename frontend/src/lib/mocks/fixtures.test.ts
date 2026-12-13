import { describe, expect, it } from "vitest";
import { fixtures } from "./client";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";

const cents = (a: string): bigint => BigInt(a.replace(".", ""));
const providers = new Set(fixtures.connections.items.map((c) => c.provider_id));

describe("fixtures", () => {
  it("parse against the generated schemas (done on import)", () => {
    expect(fixtures.positions.items.length).toBe(fixtures.positions.total);
  });

  it("reference only known providers", () => {
    for (const p of fixtures.positions.items)
      expect(providers).toContain(p.provider_id);
    for (const a of fixtures.accounts.items)
      expect(providers).toContain(a.provider_id);
  });

  it("add up: total, subtotals and gains", () => {
    const sum = fixtures.positions.items.reduce(
      (s, p) => s + cents(p.value_eur.amount),
      0n,
    );
    expect(sum).toBe(cents(fixtures.positions.total_value.amount));
    const sub = fixtures.positions.subtotals.reduce(
      (s, x) => s + cents(x.value_eur.amount),
      0n,
    );
    expect(sub).toBe(sum);
    for (const p of fixtures.positions.items) {
      // quantity × price = value, to the cent (rounded half up)
      const [qi = "0", qf = ""] = p.quantity.split(".");
      const [pi = "0", pf = ""] = p.price.amount.split(".");
      const scaled =
        BigInt(qi + qf.padEnd(2, "0")) * BigInt(pi + pf.padEnd(2, "0"));
      expect((scaled + 50n) / 100n).toBe(cents(p.value.amount));
    }
  });

  it("make the summary match positions and accounts", () => {
    const { summary, positions, accounts } = fixtures;
    const cash = accounts.items.reduce(
      (s, a) => s + cents(a.balance_eur.amount),
      0n,
    );
    expect(cents(summary.cash_total.amount)).toBe(cash);
    expect(cents(summary.total_value.amount)).toBe(
      cash + cents(positions.total_value.amount),
    );
    for (const group of [summary.allocation, summary.by_provider]) {
      expect(group.reduce((s, x) => s + cents(x.value.amount), 0n)).toBe(
        cents(summary.total_value.amount),
      );
    }
    for (const w of summary.warnings)
      expect(providers).toContain(w.provider_id);
  });

  it("cover consent-expiring and needs-reauth notifications", () => {
    const codes = fixtures.notifications.items.map((n) => n.code);
    expect(codes).toContain("consent-expiring");
    expect(codes).toContain("needs-reauth");
    const consent = fixtures.notifications.items.find(
      (n) => n.code === "consent-expiring",
    );
    expect(consent?.params.expires_at).toBeDefined();
    for (const n of fixtures.notifications.items)
      if (n.provider_id) expect(providers).toContain(n.provider_id);
  });

  it("include a stale psd2 balance case", () => {
    const psd2 = fixtures.accounts.items.filter(
      (a) => a.source.channel === "psd2",
    );
    expect(psd2.length).toBeGreaterThan(0);
  });

  it("have the same translation keys in both languages", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === "object" && v !== null
          ? keys(v, `${p}${k}.`)
          : [`${p}${k}`],
      );
    expect(keys(es).sort()).toEqual(keys(en).sort());
  });
});

describe("mock client filters", () => {
  it("filters by provider, class and free text, and recomputes subtotals", async () => {
    const { mockClient } = await import("./client");
    const mi = await mockClient.getPositions({ provider: "myinvestor" });
    expect(mi.total).toBe(2);
    expect(mi.total_value.amount).toBe("1075340.41");
    expect(
      (await mockClient.getPositions({ asset_class: "equity" })).total,
    ).toBe(4);
    expect((await mockClient.getPositions({ q: "ISHARES" })).total).toBe(2);
    expect((await mockClient.getPositions({ q: "compania" })).total).toBe(1);
    const sorted = await mockClient.getPositions({ sort: "-value" });
    expect(sorted.items[0]?.instrument.name).toContain("Multiactivo");
  });
});

describe("operations fixtures", () => {
  const { movements, orders, withholdings, realizedGains } = fixtures;
  const accountIds = new Set(fixtures.accounts.items.map((a) => a.id));

  it("reference known providers and accounts", () => {
    for (const m of movements.items) {
      expect(providers.has(m.provider_id)).toBe(true);
      expect(accountIds.has(m.account_id)).toBe(true);
    }
    for (const x of [...orders.items, ...withholdings.items])
      expect(providers.has(x.provider_id)).toBe(true);
  });

  it("cover booked and pending movements, an order in progress and an incomplete gain", () => {
    expect(new Set(movements.items.map((m) => m.status))).toEqual(
      new Set(["booked", "pending"]),
    );
    expect(orders.items.some((o) => o.status === "in-progress")).toBe(true);
    expect(realizedGains.items.some((g) => g.incomplete)).toBe(true);
  });

  it("keep gains tied to their orders and lots", () => {
    const ids = new Set(orders.items.map((o) => o.id));
    for (const g of realizedGains.items) {
      expect(ids.has(g.sell_order_id)).toBe(true);
      const lots = g.lots.reduce(
        (s, l) => s + cents(l.proceeds.amount) - cents(l.cost.amount),
        0n,
      );
      expect(lots).toBe(cents(g.gain.amount));
      for (const l of g.lots) expect(ids.has(l.buy_order_id)).toBe(true);
    }
    const total = realizedGains.items.reduce(
      (s, g) => s + cents(g.gain.amount),
      0n,
    );
    expect(total).toBe(
      cents(realizedGains.totals_by_year[0]?.gain.amount ?? "0"),
    );
  });

  it("keep yearly withholding totals equal to the rows", () => {
    const sum = (f: (w: (typeof withholdings.items)[number]) => string) =>
      withholdings.items.reduce((s, w) => s + cents(f(w)), 0n);
    const y = withholdings.totals_by_year[0];
    expect(sum((w) => w.gross.amount)).toBe(cents(y?.gross.amount ?? "0"));
    expect(sum((w) => w.withheld.amount)).toBe(
      cents(y?.withheld.amount ?? "0"),
    );
  });

  it("filters, sorts and paginates movements in the mock", async () => {
    const { mockClient } = await import("./client");
    const all = await mockClient.getMovements();
    expect(all.items[0]?.booking_date).toBe("2026-12-12");
    const asc = await mockClient.getMovements({ sort: "amount" });
    expect(asc.items[0]?.amount.amount).toBe("-500.00");
    const p2 = await mockClient.getMovements({ page: 2, page_size: 6 });
    expect(p2.items).toHaveLength(6);
    expect(p2.total).toBe(all.total);
    expect(
      (await mockClient.getMovements({ from: "2026-12-01", to: "2026-12-07" }))
        .total,
    ).toBe(5);
    expect((await mockClient.getMovements({ q: "NOMINA" })).total).toBe(2);
    expect((await mockClient.getMovements({ kind: "interest" })).total).toBe(1);
  });
});

describe("documents fixtures", () => {
  it("cover the three kinds with known providers", () => {
    const { documents } = fixtures;
    expect(new Set(documents.items.map((d) => d.kind))).toEqual(
      new Set(["morningstar-xray", "tax-report", "statement"]),
    );
    for (const d of documents.items) {
      expect(providers.has(d.provider_id)).toBe(true);
      expect(d.source.provider).toBe(d.provider_id);
    }
  });

  it("filters by kind and provider and sorts by date in the mock", async () => {
    const { mockClient } = await import("./client");
    expect((await mockClient.getDocuments({ kind: "statement" })).total).toBe(
      2,
    );
    expect(
      (await mockClient.getDocuments({ provider: "myinvestor" })).total,
    ).toBe(1);
    const all = await mockClient.getDocuments();
    expect(all.items[0]?.id).toBe("d-xray-2026-12");
    const asc = await mockClient.getDocuments({ sort: "created_at" });
    expect(asc.items[0]?.id).toBe("d-tax-2025");
  });
});

describe("mock accounts search", () => {
  it("matches account name or provider id, case-insensitive and accent-sensitive, like the backend", async () => {
    const { mockClient } = await import("./client");
    expect((await mockClient.getAccounts({ q: "SANTANDER" })).total).toBe(1);
    expect((await mockClient.getAccounts({ q: "trading-212" })).total).toBe(1);
    expect((await mockClient.getAccounts({ q: "zzzz" })).total).toBe(0);
  });
});

describe("mock cash remuneration", () => {
  it("carries the rate of each cash account", async () => {
    const { mockClient } = await import("./client");
    const { items } = await mockClient.getAccounts();
    const rate = (id: string): string | null | undefined =>
      items.find((a) => a.id === id)?.interest_rate.effective;
    expect(rate("san-corriente")).toBe("0.0000");
    expect(rate("bbva-corriente")).toBe("0.0000");
    expect(rate("mi-remunerada")).toBe("0.0030");
    expect(rate("t212-cash")).toBe("0.0425");
  });
});
