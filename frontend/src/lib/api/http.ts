import type { z } from "zod";
import type { ApiClient } from "./client";
import { ApiError } from "./errors";
import {
  zAccountList,
  zConnectionList,
  zDocumentPage,
  zExpenseBreakdown,
  zFinancialProfile,
  zIncomeEstimate,
  zMovementPage,
  zNotificationList,
  zOrderPage,
  zPriceHistory,
  zPositionPage,
  zProblem,
  zRealizedGainPage,
  zSessionUpdate,
  zSimulationResult,
  zNetWorthHistory,
  zSummary,
  zWithholdingPage,
} from "./generated/zod.gen";

const TIMEOUT_MS = 10_000;
// The token update reads the provider before answering (about 15 s with MyInvestor's pacing).
const SESSION_TIMEOUT_MS = 120_000;
// Above the backend's 60 s budget, so its `simulation-timeout` arrives before we give up.
const SIMULATION_TIMEOUT_MS = 75_000;

type Query = Record<string, string | number | null | undefined>;

/**
 * Real `ApiClient`: calls the FastAPI backend from the Next.js server (no CORS, no browser access).
 * Every response is validated with the generated Zod schema; nothing is cached.
 *
 * @param baseUrl - Backend origin, e.g. `http://localhost:8000`.
 * @param token - Better Auth session token, sent as a bearer credential: the backend
 *   answers only with the data of that session's user.
 */
export function createHttpClient(baseUrl: string, token: string): ApiClient {
  async function request<S extends z.ZodType>(
    path: string,
    schema: S,
    query: Query = {},
    send?: { method: "POST" | "PUT" | "DELETE"; body?: unknown },
    timeoutMs = TIMEOUT_MS,
  ): Promise<z.infer<S>> {
    const url = new URL(path, baseUrl);
    for (const [k, v] of Object.entries(query))
      if (v !== null && v !== undefined) url.searchParams.set(k, String(v));

    let res: Response;
    try {
      res = await fetch(url, {
        cache: "no-store", // financial data is never stored by Next
        method: send?.method ?? "GET",
        body: send?.body === undefined ? undefined : JSON.stringify(send.body),
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
          ...(send?.body === undefined
            ? {}
            : { "Content-Type": "application/json" }),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      throw new ApiError({ kind: "network" }, { cause });
    }

    const body: unknown = await res.json().catch(() => undefined);
    if (!res.ok) {
      const problem = zProblem.safeParse(body);
      if (problem.success) {
        const { status, code, detail } = problem.data;
        throw new ApiError({
          kind: "problem",
          status,
          code,
          detail: detail ?? null,
        });
      }
      throw new ApiError({
        kind: "problem",
        status: res.status,
        code: "internal-error",
        detail: null,
      });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      // paths only: the values may be financial data and must not reach logs
      const reason = parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.code}`)
        .join("; ");
      throw new ApiError({ kind: "invalid-response", reason });
    }
    return parsed.data;
  }

  const get = <S extends z.ZodType>(
    path: string,
    schema: S,
    query: Query = {},
  ): Promise<z.infer<S>> => request(path, schema, query);

  const valuePath = (key: string): string =>
    `/profile/values/${encodeURIComponent(key)}`;

  return {
    getProfile: () => get("/profile", zFinancialProfile),
    getProfileIncome: () => get("/profile/income", zIncomeEstimate),
    getProfileExpenses: () => get("/profile/expenses", zExpenseBreakdown),
    putProfilePersonal: (input) =>
      request(
        "/profile/personal",
        zFinancialProfile,
        {},
        { method: "PUT", body: input },
      ),
    putProfileValue: (key, input) =>
      request(
        valuePath(key),
        zFinancialProfile,
        {},
        { method: "PUT", body: input },
      ),
    deleteProfileValue: (key) =>
      request(valuePath(key), zFinancialProfile, {}, { method: "DELETE" }),
    getSummary: () => get("/summary", zSummary),
    getNetWorthHistory: () => get("/net-worth/history", zNetWorthHistory),
    getInstrumentPrices: (isin, range) =>
      get(`/instruments/${encodeURIComponent(isin)}/prices`, zPriceHistory, {
        range,
      }),
    getNotifications: () => get("/notifications", zNotificationList),
    getConnections: () => get("/connections", zConnectionList),
    getAccounts: (query) => get("/accounts", zAccountList, query),
    getPositions: (query) => get("/positions", zPositionPage, query),
    getMovements: (query) => get("/movements", zMovementPage, query),
    getOrders: (query) => get("/orders", zOrderPage, query),
    getWithholdings: (query) => get("/withholdings", zWithholdingPage, query),
    getRealizedGains: (query) =>
      get("/realized-gains", zRealizedGainPage, query),
    getDocuments: (query) => get("/documents", zDocumentPage, query),
    postSimulation: (input) =>
      request(
        "/simulation",
        zSimulationResult,
        {},
        { method: "POST", body: input },
        SIMULATION_TIMEOUT_MS,
      ),
    postConnectionSession: (connectionId, tokenValue) =>
      request(
        `/connections/${encodeURIComponent(connectionId)}/session`,
        zSessionUpdate,
        {},
        { method: "POST", body: { token: tokenValue } },
        SESSION_TIMEOUT_MS,
      ),
  };
}
