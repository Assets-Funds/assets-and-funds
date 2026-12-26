import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const send = vi.fn(async () => ({ outcome: "ok" }));
vi.mock("@/lib/api/client", () => ({
  getApiClient: async () => ({ postConnectionSession: send }),
}));

const post = (
  origin: string,
  headers: Record<string, string> = {},
): ReturnType<typeof POST> =>
  POST(
    new NextRequest("http://app.test/api/connections/c1/token", {
      method: "POST",
      headers: { origin, host: "app.test", ...headers },
      body: JSON.stringify({ token: "Bearer eyJabc" }),
    }),
    { params: Promise.resolve({ id: "c1" }) },
  );

describe("POST /api/connections/[id]/token", () => {
  it("rejects_another_origin_without_sending_the_token", async () => {
    expect((await post("http://evil.test")).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it("accepts_a_list_of_forwarded_hosts", async () => {
    const res = await post("http://app.test", {
      "x-forwarded-host": "app.test, proxy.test",
    });
    expect(res.status).toBe(200);
  });

  it("forwards_the_clean_token_from_our_origin", async () => {
    expect(await (await post("http://app.test")).json()).toEqual({
      result: "ok",
    });
    expect(send).toHaveBeenCalledWith("c1", "eyJabc");
  });
});
