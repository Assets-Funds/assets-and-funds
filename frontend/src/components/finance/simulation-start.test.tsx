import { createTranslator } from "next-intl";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getApiClient, type ApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { formatMoney } from "@/lib/format";
import fixtures from "@/lib/mocks/fixtures/summary.json";
import { profileFixtures } from "@/lib/mocks/profile";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import { SimulationStart } from "./simulation-start";

const page = vi.hoisted(() => ({
  locale: "es-ES" as "es-ES" | "en-GB",
  hidden: false,
}));
vi.mock("next-intl/server", () => ({
  getLocale: async () => page.locale,
  getTranslations: async (namespace: "privacy") =>
    createTranslator({
      locale: page.locale,
      messages: page.locale === "en-GB" ? en : es,
      namespace,
      onError: (error) => {
        throw error; // a missing message fails the test
      },
    }),
}));
vi.mock("@/lib/preferences", () => ({ getPrivacy: async () => page.hidden }));
vi.mock("@/lib/api/client", () => ({ getApiClient: vi.fn() }));

type Read = "summary" | "income" | "expenses";
type Case = {
  net?: string | null;
  spending?: string | null;
  failing?: readonly Read[];
};

async function render({
  net = "30000",
  spending = "18000",
  failing = [],
}: Case = {}): Promise<string> {
  const read = (name: Read, data: unknown) => async () => {
    if (failing.includes(name)) throw new ApiError({ kind: "network" });
    return data;
  };
  const { income, expenses } = profileFixtures;
  vi.mocked(getApiClient).mockResolvedValue({
    getSummary: read("summary", {
      ...fixtures,
      total_value: { amount: "123456.78", currency: "EUR" },
      as_of: "2026-12-13T06:00:00Z",
      warnings: [],
    }),
    getProfileIncome: read("income", {
      ...income,
      take_home: { ...income.take_home, total: net },
    }),
    getProfileExpenses: read("expenses", {
      ...expenses,
      annual_total: spending,
    }),
  } as unknown as ApiClient); // only the reads are used
  const stream = await renderToReadableStream(<SimulationStart />);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

const euros = (amount: string): string =>
  formatMoney(amount, "EUR", page.locale);
const links = (html: string): string[] =>
  [...html.matchAll(/href="(\/perfil[^"]*)"/g)].map((m) => m[1] ?? "");

beforeEach(() => {
  page.locale = "es-ES";
  page.hidden = false;
});

describe("simulation start", () => {
  it.each([
    ["es-ES", "Ahorro mensual estimado", "Datos a"],
    ["en-GB", "Estimated monthly savings", "Data as of"],
  ] as const)("render_%s_showsBothFiguresAndTheDate", async (locale, ...t) => {
    page.locale = locale;

    const html = await render();

    for (const text of [...t, euros("123456.78"), euros("1000")])
      expect(html).toContain(text);
    expect(links(html)).toEqual(["/perfil"]);
  });

  it("render_spendingAboveIncome_showsNegativeSavings", async () => {
    const html = await render({ net: "12000" });

    expect(html).toContain(euros("-500"));
  });

  it.each([
    [{ net: null }, ["/perfil#ingresos", "/perfil"]],
    [{ spending: null }, ["/perfil#gastos", "/perfil"]],
  ])("render_missing%j_linksToProfile", async (missing, expected) => {
    const html = await render(missing);

    expect(html).toContain("Sin dato");
    expect(html).toContain(euros("123456.78"));
    expect(links(html)).toEqual(expected);
  });

  it("render_failedSummary_keepsSavings", async () => {
    const html = await render({ failing: ["summary"] });

    expect(html).toContain("El servidor de datos no responde.");
    expect(html).toContain(euros("1000"));
    expect(html).not.toContain("Datos a");
  });

  it.each(["income", "expenses"] as const)(
    "render_failed_%s_keepsWealth",
    async (name) => {
      const html = await render({ failing: [name] });

      expect(html).toContain("El servidor de datos no responde.");
      expect(html).toContain(euros("123456.78"));
      expect(html).not.toContain("Sin dato");
    },
  );

  it("render_privacy_writesNoAmount", async () => {
    page.hidden = true;

    const html = await render();

    expect(html).toContain("Importe oculto");
    expect(html).not.toContain(euros("123456.78"));
    expect(html).not.toContain(euros("1000"));
    expect(html).not.toContain("123456");
  });
});
