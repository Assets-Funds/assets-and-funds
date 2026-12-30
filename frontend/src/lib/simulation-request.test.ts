import { afterEach, describe, expect, it, vi } from "vitest";
import fixture from "@/lib/mocks/fixtures/simulation.json";
import { requestSimulation } from "./simulation-request";

const TEXT = { horizon: "10", inflation: "2", salary_growth: "2" };

describe("requestSimulation", () => {
  afterEach(() => vi.unstubAllGlobals());

  const answer = (response: Partial<Response>) => {
    const send = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", send);
    return send;
  };

  it("requestSimulation_reply_isReturnedWithoutFollowingRedirects", async () => {
    const send = answer({
      json: async () => ({ status: "ok", result: fixture }),
    });

    expect(await requestSimulation(TEXT)).toMatchObject({ status: "ok" });
    expect(send).toHaveBeenCalledWith("/api/simulation", {
      method: "POST",
      body: JSON.stringify(TEXT),
      redirect: "manual",
    });
  });

  it("requestSimulation_redirect_isSignedOut", async () => {
    answer({ type: "opaqueredirect" });

    expect(await requestSimulation(TEXT)).toEqual({ status: "signedOut" });
  });

  it.each([
    ["unreadable", async () => Promise.reject(new SyntaxError("html"))],
    ["unknown", async () => ({ status: "surprise" })],
  ])("requestSimulation_%sReply_isFailed", async (_, json) => {
    answer({ json });

    expect(await requestSimulation(TEXT)).toEqual({ status: "failed" });
  });

  it("requestSimulation_networkError_isFailed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));

    expect(await requestSimulation(TEXT)).toEqual({ status: "failed" });
  });
});
