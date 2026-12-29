import { ApiError } from "@/lib/api/errors";
import type {
  PostSimulationData,
  SimulationResult,
  SimulationYear,
} from "@/lib/api/generated";

const monthIndex = (day: string): number =>
  Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));

/**
 * Illustrative projection for the mock: it cuts the fixture to the asked horizon and takes the goal month
 * from the request. It ignores the rates, the amount and the rest of the goal, so its figures are not a
 * calculation of what was asked.
 *
 * @param base - Fixture with every year and a goal.
 * @param input - What would be sent to the backend.
 * @returns The fixture cut to the request; without a goal its outcome is `null`.
 * @throws ApiError 422 `invalid-filter` when the goal is outside the horizon, as the backend does.
 */
export function mockSimulation(
  base: SimulationResult,
  input: PostSimulationData["body"],
): SimulationResult {
  const { horizon, goal } = input;
  if (goal) {
    const months = monthIndex(goal.target_date) - monthIndex(base.as_of);
    if (months < 1 || months > horizon * 12)
      throw new ApiError({
        kind: "problem",
        status: 422,
        code: "invalid-filter",
        detail: "target_date",
      });
  }
  const cut = (years: readonly SimulationYear[]): SimulationYear[] =>
    years.slice(0, horizon + 1);
  const outcome = base.projection?.goal;
  return {
    ...base,
    horizon,
    projection: base.projection && {
      years: cut(base.projection.years),
      goal:
        goal && outcome
          ? {
              ...outcome,
              month: `${goal.target_date.slice(0, 7)}-01`,
              baseline_available: cut(outcome.baseline_available),
              available: cut(outcome.available),
              wealth: cut(outcome.wealth),
            }
          : null,
    },
  };
}
