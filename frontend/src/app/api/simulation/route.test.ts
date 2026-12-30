import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type ApiErrorKind } from "@/lib/api/errors";
import { POST } from "./route";

const run = vi.fn();
vi.mock("@/lib/api/client", () => ({
  getApiClient: async () => ({ postSimulation: run }),
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es-ES" }));

const TEXT = { horizon: "10", inflation: "2,5", salary_growth: "-1" };

const post = (
  body: string = JSON.stringify(TEXT),
  origin = "http://app.test",
): ReturnType<typeof POST> =>
  POST(
    new NextRequest("http://app.test/api/simulation", {
      method: "POST",
      headers: { origin, host: "app.test" },
      body,
    }),
  );

const fail = (info: ApiErrorKind) => run.mockRejectedValue(new ApiError(info));
const problem = (
  status: number,
  code: "invalid-filter" | "simulation-timeout" | "internal-error",
  detail: string | null = null,
) => fail({ kind: "problem", status, code, detail });

describe("POST /api/simulation", () => {
  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue({ horizon: 10 });
  });

  it("post_anotherOrigin_rejectsWithoutRunning", async () => {
    const res = await post(JSON.stringify(TEXT), "http://evil.test");

    expect(res.status).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });

  it("post_validText_runsWithApiValuesAndIsNotCached", async () => {
    const res = await post();

    expect(run).toHaveBeenCalledWith({
      horizon: 10,
      assumptions: {
        inflation: "0.025",
        salary_growth: "-0.01",
        fixed_keys: [],
      },
    });
    expect(await res.json()).toEqual({
      status: "ok",
      result: { horizon: 10 },
    });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    ["not json", ["form"]],
    ["null", ["form"]],
    [JSON.stringify({ horizon: "10" }), ["form"]],
    [JSON.stringify({ ...TEXT, inflation: "x" }), ["inflation"]],
  ])("post_body_%s_isInvalidWithoutRunning", async (body, fields) => {
    const res = await post(body);

    expect(await res.json()).toEqual({ status: "invalid", fields });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ["target_date", ["target_date"]],
    ["target_date, body, horizon", ["target_date", "form", "horizon"]],
    [null, ["form"]],
  ])("post_422_%s_namesTheFields", async (detail, fields) => {
    problem(422, "invalid-filter", detail);

    expect(await (await post()).json()).toEqual({ status: "invalid", fields });
  });

  it("post_simulationTimeout_reportsTimeout", async () => {
    problem(503, "simulation-timeout");

    expect(await (await post()).json()).toEqual({ status: "timeout" });
  });

  it.each([
    ["network", () => fail({ kind: "network" })],
    ["serverError", () => problem(500, "internal-error")],
  ])("post_%s_reportsFailure", async (_, arrange) => {
    arrange();

    const res = await post();

    expect(await res.json()).toEqual({ status: "failed" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("post_unexpectedError_isRethrown", async () => {
    run.mockRejectedValue(new TypeError("bug"));

    await expect(post()).rejects.toThrow("bug");
  });
});
