import { describe, expect, it, vi } from "vitest";
import { getApiClient } from "@/lib/api/client";
import type { PostSimulationData } from "@/lib/api/generated";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import { mockClient } from "./client";

const scenario = vi.hoisted(() => ({ value: "" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => scenario }),
}));
vi.mock("@/lib/auth/session", () => ({
  requireSession: async () => ({ session: { token: "session-token" } }),
}));

const HORIZONS = [1, 2, 3, 5, 10, 15, 20, 25, 30, 40] as const;
const assumptions = { salary_growth: "0.02", inflation: "0.02" };
const goal = (target_date: string) => ({
  kind: "car" as const,
  amount: "1000",
  target_date,
  price_basis: "nominal" as const,
});

describe("mock simulation", () => {
  it.each(HORIZONS)("answers %i years without a goal", async (horizon) => {
    const result = await mockClient.postSimulation({ horizon, assumptions });
    expect(zSimulationResult.parse(result).horizon).toBe(horizon);
    expect(result.projection?.years.map((y) => y.year)).toEqual(
      Array.from({ length: horizon + 1 }, (_, year) => year),
    );
    expect(result.projection?.goal).toBeNull();
  });

  it.each(HORIZONS)(
    "evaluates a goal in the last month of %i years",
    async (horizon) => {
      // the fixture is dated December 2026
      const input: PostSimulationData["body"] = {
        horizon,
        assumptions,
        goal: goal(`${2026 + horizon}-12-31`),
      };
      const outcome = (await mockClient.postSimulation(input)).projection?.goal;
      expect(outcome?.month).toBe(`${2026 + horizon}-12-01`);
      for (const series of [
        outcome?.baseline_available,
        outcome?.available,
        outcome?.wealth,
      ])
        expect(series).toHaveLength(horizon + 1);
    },
  );

  it.each(["2026-12-31", "2028-01-01"])(
    "rejects a goal on %s, outside one year",
    async (target) => {
      await expect(
        mockClient.postSimulation({
          horizon: 1,
          assumptions,
          goal: goal(target),
        }),
      ).rejects.toMatchObject({
        info: { status: 422, code: "invalid-filter", detail: "target_date" },
      });
    },
  );

  it("fails like an unreachable backend in the down scenario", async () => {
    scenario.value = "down";
    const client = await getApiClient();
    await expect(
      client.postSimulation({ horizon: 1, assumptions }),
    ).rejects.toMatchObject({ info: { kind: "network" } });
  });
});
