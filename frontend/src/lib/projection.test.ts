import { describe, expect, it } from "vitest";
import { zSimulationResult } from "@/lib/api/generated/zod.gen";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import { pickScenarios, yearLabel } from "./projection";

const year = zSimulationResult.parse(fixture).projection!.years.at(-1)!;

describe("projection", () => {
  it("pickScenarios_real_readsTheMoneyOfTheStartDate", () => {
    expect(pickScenarios(year, "real")).toEqual({
      low: year.real_p10,
      mid: year.real_p50,
      high: year.real_p90,
    });
  });

  it("pickScenarios_nominal_readsTheMoneyOfEachYear", () => {
    expect(pickScenarios(year, "nominal")).toEqual({
      low: year.p10,
      mid: year.p50,
      high: year.p90,
    });
  });

  it.each([
    ["2026-12-31T23:59:59Z", 0, 2026],
    ["2026-12-13T06:00:00Z", 40, 2066],
  ])("yearLabel_%s_plus%i_is%i", (asOf, offset, expected) => {
    expect(yearLabel(asOf, offset)).toBe(expected);
  });
});
