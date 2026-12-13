import type {
  AccountList,
  ConnectionList,
  GetAccountsData,
  GetPositionsData,
  NotificationList,
  PositionPage,
  Summary,
} from "./generated";
import { createHttpClient } from "./http";
import { mockClient } from "@/lib/mocks/client";

/** Everything the screens read from the backend; mock and HTTP implementations satisfy it. */
export type ApiClient = {
  getSummary(): Promise<Summary>;
  getNotifications(): Promise<NotificationList>;
  getConnections(): Promise<ConnectionList>;
  getAccounts(
    query?: NonNullable<GetAccountsData["query"]>,
  ): Promise<AccountList>;
  getPositions(
    query?: NonNullable<GetPositionsData["query"]>,
  ): Promise<PositionPage>;
};

/**
 * Returns the client for `API_MODE` (server-side env): `mock` (default) or `http`.
 * `http` talks to `API_BASE_URL` (default `http://localhost:8000`).
 */
export function getApiClient(): ApiClient {
  const mode = process.env.API_MODE ?? "mock";
  if (mode === "mock") return mockClient;
  if (mode === "http")
    return createHttpClient(
      process.env.API_BASE_URL ?? "http://localhost:8000",
    );
  throw new Error(`Unknown API_MODE "${mode}" (expected "mock" or "http")`);
}
