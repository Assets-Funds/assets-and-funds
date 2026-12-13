import type { ApiClient } from "@/lib/api/client";
import {
  zAccountList,
  zConnectionList,
  zPositionPage,
} from "@/lib/api/generated/zod.gen";
import accounts from "./fixtures/accounts.json";
import connections from "./fixtures/connections.json";
import positions from "./fixtures/positions.json";

/** Fixtures validated against the generated schemas, as the real client's responses will be. */
export const fixtures = {
  connections: zConnectionList.parse(connections),
  accounts: zAccountList.parse(accounts),
  positions: zPositionPage.parse(positions),
} as const;

// shortcut: filters are not applied (the fixtures are small); apply them in the portfolio milestone
export const mockClient: ApiClient = {
  getConnections: async () => fixtures.connections,
  getAccounts: async () => fixtures.accounts,
  getPositions: async () => fixtures.positions,
};
