import { afterEach, describe, expect, it, vi } from "vitest";
import accounts from "@/lib/mocks/fixtures/accounts.json";
import documents from "@/lib/mocks/fixtures/documents.json";
import movements from "@/lib/mocks/fixtures/movements.json";
import orders from "@/lib/mocks/fixtures/orders.json";
import expenses from "@/lib/mocks/fixtures/expenses.json";
import income from "@/lib/mocks/fixtures/income.json";
import profile from "@/lib/mocks/fixtures/profile.json";
import simulation from "@/lib/mocks/fixtures/simulation.json";
import { ApiError } from "./errors";
import { createHttpClient } from "./http";

const json = (body: unknown, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    ...init,
  });

function stub(res: Response | Error): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

const client = createHttpClient("http://backend.test", "session-token");
const failure = async (p: Promise<unknown>): Promise<ApiError> =>
  p.then(
    () => {
      throw new Error("expected a rejection");
    },
    (e: unknown) => e as ApiError,
  );

afterEach(() => vi.unstubAllGlobals());

describe("http client", () => {
  it("validates the response, sends the query and never caches", async () => {
    const fetchMock = stub(json(accounts));
    const list = await client.getAccounts({ provider: "myinvestor", q: null });
    expect(list.total).toBe(accounts.total);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.toString()).toBe(
      "http://backend.test/accounts?provider=myinvestor",
    );
    expect(init.cache).toBe("no-store");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer session-token",
    );
  });

  it("accepts decimal strings with ten decimals", async () => {
    const first = accounts.items[0];
    const body = {
      ...accounts,
      items: [
        { ...first, balance: { amount: "1853.9400000000", currency: "EUR" } },
      ],
    };
    stub(json(body));
    const list = await client.getAccounts();
    expect(list.items[0]?.balance.amount).toBe("1853.9400000000");
  });

  it("reads movements and orders with their query", async () => {
    const fetchMock = stub(json(movements));
    const page = await client.getMovements({ sort: "-amount", page: 2 });
    expect(page.items.some((m) => m.status === "pending")).toBe(true);
    const [url] = fetchMock.mock.calls[0] as unknown as [URL];
    expect(url.search).toBe("?sort=-amount&page=2");
    stub(json(orders));
    expect((await client.getOrders({ status: "in-progress" })).total).toBe(
      orders.total,
    );
  });

  it("reads documents with the kind filter", async () => {
    const fetchMock = stub(json(documents));
    const page = await client.getDocuments({ kind: "morningstar-xray" });
    expect(page.total).toBe(documents.total);
    const [url] = fetchMock.mock.calls[0] as unknown as [URL];
    expect(url.search).toBe("?kind=morningstar-xray");
  });

  it("maps problem+json to its code", async () => {
    stub(
      new Response(
        JSON.stringify({
          type: "about:blank",
          title: "Bad",
          status: 422,
          code: "invalid-filter",
        }),
        {
          status: 422,
          headers: { "content-type": "application/problem+json" },
        },
      ),
    );
    const e = await failure(client.getSummary());
    expect(e.info).toEqual({
      kind: "problem",
      status: 422,
      code: "invalid-filter",
      detail: null,
    });
  });

  it("maps a non-problem error body to internal-error", async () => {
    stub(new Response("<html>", { status: 502 }));
    const e = await failure(client.getSummary());
    expect(e.info).toMatchObject({
      kind: "problem",
      status: 502,
      code: "internal-error",
    });
  });

  it("maps network failures", async () => {
    stub(new TypeError("fetch failed"));
    expect((await failure(client.getConnections())).info).toEqual({
      kind: "network",
    });
  });

  it("rejects responses that break the contract without leaking values", async () => {
    stub(
      json({
        items: [{ id: "secret-value" }],
        page: 1,
        page_size: 1,
        total: 1,
      }),
    );
    const e = await failure(client.getNotifications());
    expect(e.info.kind).toBe("invalid-response");
    expect(JSON.stringify(e.info)).not.toContain("secret-value");
  });

  it("posts the token as JSON to the connection's session and validates the outcome", async () => {
    const fetchMock = stub(json({ outcome: "failed" }));
    const res = await client.postConnectionSession("conn 1", "abc");
    expect(res.outcome).toBe("failed");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.toString()).toBe(
      "http://backend.test/connections/conn%201/session",
    );
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ token: "abc" }));
    expect(init.cache).toBe("no-store");
  });

  it("waits longer for the token update, which reads the provider first", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    stub(json({ outcome: "ok" }));
    await client.postConnectionSession("c", "t");
    expect(timeout).toHaveBeenCalledWith(120_000);
    timeout.mockRestore();
  });

  it("rejects an outcome the contract does not know", async () => {
    stub(json({ outcome: "maybe" }));
    const e = await failure(client.postConnectionSession("c", "t"));
    expect(e.info.kind).toBe("invalid-response");
  });

  const request = {
    horizon: 1 as const,
    assumptions: { salary_growth: "0.02", inflation: "0.02" },
    goal: {
      kind: "car" as const,
      amount: "987654.32",
      target_date: "2027-06-15",
      price_basis: "nominal" as const,
    },
  };

  it("posts a simulation in the body, never in the URL, and never caches it", async () => {
    const fetchMock = stub(json(simulation));
    await client.postSimulation(request);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.toString()).toBe("http://backend.test/simulation");
    expect(init.method).toBe("POST");
    expect(init.cache).toBe("no-store");
    expect(JSON.parse(String(init.body))).toEqual(request);
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer session-token",
    );
    expect(new Headers(init.headers).get("Content-Type")).toBe(
      "application/json",
    );
  });

  it("maps a simulation that ran out of time to its code", async () => {
    const problem = {
      type: "about:blank",
      title: "The projection took too long",
      status: 503,
      code: "simulation-timeout",
      detail: null,
    };
    stub(json(problem, { status: 503 }));
    const error = await failure(client.postSimulation(request));
    expect(error.info).toMatchObject({
      status: 503,
      code: "simulation-timeout",
    });
  });

  it("rejects an invalid simulation without repeating its values", async () => {
    stub(json({ ...simulation, as_of: "987654.32" }));
    const error = await failure(client.postSimulation(request));
    expect(error.info.kind).toBe("invalid-response");
    expect(JSON.stringify(error.info)).not.toContain("987654.32");
  });

  it("reads the profile, the income and the expenses", async () => {
    for (const [body, path, call] of [
      [profile, "/profile", () => client.getProfile()],
      [income, "/profile/income", () => client.getProfileIncome()],
      [expenses, "/profile/expenses", () => client.getProfileExpenses()],
    ] as const) {
      const fetchMock = stub(json(body));
      await call();
      const [url, init] = fetchMock.mock.calls[0] as unknown as [
        URL,
        RequestInit,
      ];
      expect(url.toString()).toBe(`http://backend.test${path}`);
      expect(init.method).toBe("GET");
    }
  });

  const personal = { age: 34, age_as_of: "2026-12-13" };
  const value = {
    kind: "bill" as const,
    amount: "65.00",
    currency: "EUR",
    frequency: "monthly" as const,
  };

  it.each([
    ["/profile/personal", personal, () => client.putProfilePersonal(personal)],
    [
      "/profile/values/other-spending",
      value,
      () => client.putProfileValue("other-spending", value),
    ],
  ])("puts %s with its JSON body", async (path, body, call) => {
    const fetchMock = stub(json(profile));
    await call();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.toString()).toBe(`http://backend.test${path}`);
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual(body);
    expect(new Headers(init.headers).get("Content-Type")).toBe(
      "application/json",
    );
  });

  it("deletes a manual value without a body", async () => {
    const fetchMock = stub(json(profile));
    await client.deleteProfileValue("base-salary");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.toString()).toBe(
      "http://backend.test/profile/values/base-salary",
    );
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });

  it("keeps the field names of a rejected write", async () => {
    const problem = {
      type: "about:blank",
      title: "Invalid filter",
      status: 422,
      code: "invalid-filter",
      detail: "amount, frequency",
    };
    stub(json(problem, { status: 422 }));
    const error = await failure(client.putProfileValue("base-salary", value));
    expect(error.info).toEqual({
      kind: "problem",
      status: 422,
      code: "invalid-filter",
      detail: "amount, frequency",
    });
  });
});
