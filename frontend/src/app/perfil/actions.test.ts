import { beforeEach, describe, expect, it, vi } from "vitest";
import { getApiClient, type ApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { createMockProfile, profileFixtures } from "@/lib/mocks/profile";
import { restoreValue, savePersonal, saveValue } from "./actions";

const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "es-ES" }));
vi.mock("@/lib/api/client", () => ({ getApiClient: vi.fn() }));

const CANDIDATE = "00000000-0000-4000-8000-000000000005";
const personal = { age: "34", province: "28", city: "", deduction_rate: "" };
const salary = {
  kind: "base-salary",
  amount: "2.200,50",
  frequency: "monthly",
  basis: "net",
};

const rejected = (status: number, detail: string | null) =>
  new ApiError({ kind: "problem", status, code: "invalid-filter", detail });

function stubClient(failure?: ApiError) {
  const mock = createMockProfile();
  const writing = <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    vi.fn(failure ? async () => Promise.reject(failure) : call);
  const client = {
    getProfile: vi.fn(mock.getProfile),
    getProfileExpenses: vi.fn(mock.getProfileExpenses),
    putProfilePersonal: writing(mock.putProfilePersonal),
    putProfileValue: writing(mock.putProfileValue),
    deleteProfileValue: writing(mock.deleteProfileValue),
  };
  // only the profile calls are used by the actions
  vi.mocked(getApiClient).mockResolvedValue(client as unknown as ApiClient);
  return client;
}

beforeEach(() => vi.clearAllMocks());

describe("profile actions", () => {
  it("savePersonal_validText_writesAndRevalidates", async () => {
    const client = stubClient();

    const result = await savePersonal(personal);

    expect(result).toEqual({ status: "ok" });
    expect(client.putProfilePersonal).toHaveBeenCalledWith(
      expect.objectContaining({ age: 34, community: "13" }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/perfil");
  });

  it("saveValue_validText_keepsTheCurrencyAndReadsTheLocale", async () => {
    const client = stubClient();

    const result = await saveValue("base-salary", salary);

    expect(result).toEqual({ status: "ok" });
    expect(client.putProfileValue).toHaveBeenCalledWith(
      "base-salary",
      expect.objectContaining({ amount: "2200.50", currency: "EUR" }),
    );
  });

  const bill = { kind: "bill", amount: "24,50", frequency: "monthly" };

  it("saveValue_candidateWithoutRow_sendsEurAndTheDetectedLabel", async () => {
    const client = stubClient();

    await saveValue(CANDIDATE, bill);

    expect(client.putProfileValue).toHaveBeenCalledWith(
      CANDIDATE,
      expect.objectContaining({ label: "Tienda Demo", currency: "EUR" }),
    );
  });

  it.each(["residual", "ignore"] as const)(
    "saveValue_candidate%s_leavesTheRecurringExpensesAlone",
    async (treatment) => {
      const client = stubClient();
      const before = (await client.getProfileExpenses()).recurring.length;

      const result = await saveValue(CANDIDATE, { ...bill, treatment });

      expect(result).toEqual({ status: "ok" });
      const after = await client.getProfileExpenses();
      expect(after.candidates.map((c) => c.key)).not.toContain(CANDIDATE);
      expect(after.recurring).toHaveLength(before);
    },
  );

  it.each([
    ["a".repeat(101), "a".repeat(100)],
    [null, null],
  ])(
    "saveValue_candidateLabel_isCutToTheContractOrLeftUnknown",
    async (detected, sent) => {
      const client = stubClient();
      client.getProfileExpenses.mockResolvedValue({
        ...profileFixtures.expenses,
        candidates: profileFixtures.expenses.candidates.map((c) => ({
          ...c,
          label: detected,
        })),
      });

      await saveValue(CANDIDATE, bill);

      expect(client.putProfileValue).toHaveBeenCalledWith(
        CANDIDATE,
        expect.objectContaining({ label: sent }),
      );
    },
  );

  it("saveValue_detectedExpensesCannotBeRead_failsWithoutWriting", async () => {
    const client = stubClient();
    client.getProfileExpenses.mockRejectedValue(
      new ApiError({ kind: "network" }),
    );

    expect(await saveValue(CANDIDATE, bill)).toEqual({ status: "failed" });
    expect(client.putProfileValue).not.toHaveBeenCalled();
  });

  it("saveValue_invalidText_writesNothing", async () => {
    const client = stubClient();

    const result = await saveValue("base-salary", {
      ...salary,
      amount: "1.23",
    });

    expect(result).toEqual({ status: "invalid", fields: ["amount"] });
    expect(client.putProfileValue).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("actions_argumentsThatAreNotTheForm_areFormErrors", async () => {
    stubClient();
    const form = { status: "invalid", fields: ["form"] };

    // a server action receives whatever the browser sends
    expect(await savePersonal({ ...personal, age: 34 as never })).toEqual(form);
    expect(await saveValue("../personal", salary)).toEqual(form);
    expect(await restoreValue("nope")).toEqual(form);
    expect(getApiClient).not.toHaveBeenCalled();
  });

  it("saveValue_rejectedByTheBackend_mapsKnownAndUnknownFields", async () => {
    stubClient(rejected(422, "amount, body, key"));

    const result = await saveValue("base-salary", salary);

    expect(result).toEqual({ status: "invalid", fields: ["amount", "form"] });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("savePersonal_rejectedWithoutDetail_isAFormError", async () => {
    stubClient(rejected(422, null));

    const result = await savePersonal(personal);

    expect(result).toEqual({ status: "invalid", fields: ["form"] });
  });

  it.each([new ApiError({ kind: "network" }), rejected(500, null)])(
    "writes_backendFails_returnFailed",
    async (failure) => {
      stubClient(failure);

      expect(await savePersonal(personal)).toEqual({ status: "failed" });
      expect(await saveValue("base-salary", salary)).toEqual({
        status: "failed",
      });
      expect(await restoreValue("base-salary")).toEqual({ status: "failed" });
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it("saveValue_profileCannotBeRead_failsWithoutWriting", async () => {
    const client = stubClient();
    client.getProfile.mockRejectedValue(new ApiError({ kind: "network" }));

    expect(await saveValue("base-salary", salary)).toEqual({
      status: "failed",
    });
    expect(client.putProfileValue).not.toHaveBeenCalled();
  });

  it("restoreValue_manualValue_deletesAndRevalidates", async () => {
    const client = stubClient();
    const key = profileFixtures.profile.values[3]?.key ?? "";

    expect(await restoreValue(key)).toEqual({ status: "ok" });
    expect(client.deleteProfileValue).toHaveBeenCalledWith(key);
    expect(revalidatePath).toHaveBeenCalledWith("/perfil");
  });
});
