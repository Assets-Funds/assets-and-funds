import type {
  AccountList,
  ConnectionList,
  DocumentPage,
  ExpenseBreakdown,
  FinancialProfile,
  GetAccountsData,
  GetDocumentsData,
  GetMovementsData,
  GetOrdersData,
  GetPositionsData,
  GetRealizedGainsData,
  GetWithholdingsData,
  IncomeEstimate,
  MovementPage,
  PriceHistory,
  NetWorthHistory,
  NotificationList,
  OrderPage,
  PositionPage,
  PostSimulationData,
  PutProfilePersonalData,
  PutProfileValueData,
  RealizedGainPage,
  SessionUpdate,
  SimulationResult,
  Summary,
  WithholdingPage,
} from "./generated";
import { cookies } from "next/headers";
import { requireSession } from "@/lib/auth/session";
import { ApiError } from "./errors";
import { createHttpClient } from "./http";
import { mockClient } from "@/lib/mocks/client";

/** Everything the screens read from the backend; mock and HTTP implementations satisfy it. */
export type ApiClient = {
  getSummary(): Promise<Summary>;
  getNetWorthHistory(): Promise<NetWorthHistory>;
  /** Closes of one instrument over a range; fails with `not-found` when it has no price source. */
  getInstrumentPrices(
    isin: string,
    range: PriceHistory["range"],
  ): Promise<PriceHistory>;
  getNotifications(): Promise<NotificationList>;
  getConnections(): Promise<ConnectionList>;
  getAccounts(
    query?: NonNullable<GetAccountsData["query"]>,
  ): Promise<AccountList>;
  getPositions(
    query?: NonNullable<GetPositionsData["query"]>,
  ): Promise<PositionPage>;
  getMovements(
    query?: NonNullable<GetMovementsData["query"]>,
  ): Promise<MovementPage>;
  getOrders(query?: NonNullable<GetOrdersData["query"]>): Promise<OrderPage>;
  getWithholdings(
    query?: NonNullable<GetWithholdingsData["query"]>,
  ): Promise<WithholdingPage>;
  getRealizedGains(
    query?: NonNullable<GetRealizedGainsData["query"]>,
  ): Promise<RealizedGainPage>;
  getDocuments(
    query?: NonNullable<GetDocumentsData["query"]>,
  ): Promise<DocumentPage>;
  /**
   * Projects net worth from the user's stored data. A POST only so the private assumptions and goal travel
   * in the body: it writes nothing.
   */
  postSimulation(input: PostSimulationData["body"]): Promise<SimulationResult>;
  /** The user's private inputs: personal data, suggestions and manual values. */
  getProfile(): Promise<FinancialProfile>;
  getProfileIncome(): Promise<IncomeEstimate>;
  getProfileExpenses(): Promise<ExpenseBreakdown>;
  /** Replaces the personal data: a null or missing field clears it. */
  putProfilePersonal(
    input: PutProfilePersonalData["body"],
  ): Promise<FinancialProfile>;
  /** Sets the manual value of a concept, which wins over its suggestion. */
  putProfileValue(
    key: string,
    input: PutProfileValueData["body"],
  ): Promise<FinancialProfile>;
  /** Removes the manual value of a concept, restoring its suggestion. */
  deleteProfileValue(key: string): Promise<FinancialProfile>;
  /**
   * Hands a private-API provider's web token to the backend, which stores
   * it encrypted and reads the provider once. The token is never kept on this side.
   */
  postConnectionSession(
    connectionId: string,
    token: string,
  ): Promise<SessionUpdate>;
};

const down = (): Promise<never> =>
  Promise.reject(new ApiError({ kind: "network" }));
/** Mock `down` scenario: every call fails like an unreachable backend. */
const downClient: ApiClient = {
  getSummary: down,
  getNetWorthHistory: down,
  getInstrumentPrices: down,
  getNotifications: down,
  getConnections: down,
  getAccounts: down,
  getPositions: down,
  getMovements: down,
  getOrders: down,
  getWithholdings: down,
  getRealizedGains: down,
  getDocuments: down,
  postSimulation: down,
  getProfile: down,
  getProfileIncome: down,
  getProfileExpenses: down,
  putProfilePersonal: down,
  putProfileValue: down,
  deleteProfileValue: down,
  postConnectionSession: down,
};

/**
 * Returns the client for `API_MODE` (server-side env): `mock` (default) or `http`. Either way a
 * live session is required: without one the visitor goes to the sign-in page, so no screen
 * reads data anonymously.
 * `http` talks to `API_BASE_URL` (default `http://localhost:8000`). Only in `mock` mode,
 * the cookie `scenario=down` makes every call fail, to see the error states.
 */
export async function getApiClient(): Promise<ApiClient> {
  const session = await requireSession();
  const mode = process.env.API_MODE ?? "mock";
  if (mode === "mock")
    return (await cookies()).get("scenario")?.value === "down"
      ? downClient
      : mockClient;
  if (mode === "http")
    return createHttpClient(
      process.env.API_BASE_URL ?? "http://localhost:8000",
      session.session.token,
    );
  throw new Error(`Unknown API_MODE "${mode}" (expected "mock" or "http")`);
}
