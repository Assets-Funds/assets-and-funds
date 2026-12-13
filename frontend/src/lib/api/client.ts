import type {
  AccountList,
  ConnectionList,
  GetAccountsData,
  GetPositionsData,
  NotificationList,
  PositionPage,
  Summary,
} from "./generated";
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

/** Returns the client for `API_MODE` (server-side env). Only `mock` exists so far. */
export function getApiClient(): ApiClient {
  return mockClient;
}
