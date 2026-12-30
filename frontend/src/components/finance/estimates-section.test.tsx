import { createTranslator } from "next-intl";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getApiClient, type ApiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type {
  ExpenseBreakdown,
  FinancialProfile,
  IncomeEstimate,
} from "@/lib/api/generated";
import { formatDate, formatMoney, type Locale } from "@/lib/format";
import { createMockProfile, profileFixtures } from "@/lib/mocks/profile";
import en from "../../../messages/en.json";
import es from "../../../messages/es.json";
import { EstimatesSection } from "./estimates-section";

const page = vi.hoisted(() => ({
  locale: "es-ES" as "es-ES" | "en-GB",
  hidden: false,
}));
vi.mock("next-intl/server", () => ({
  getLocale: async () => page.locale,
  getTranslations: async (namespace: "estimates") =>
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
// there is no router outside the app
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  unstable_rethrow: vi.fn(),
}));

type State = {
  profile: FinancialProfile;
  income: IncomeEstimate;
  expenses: ExpenseBreakdown;
};

const down = new ApiError({ kind: "network" });

async function render(
  state: Partial<State> = {},
  failing: readonly (keyof State)[] = [],
): Promise<string> {
  const data = { ...profileFixtures, ...state };
  const read = (name: keyof State) => async () => {
    if (failing.includes(name)) throw down;
    return data[name];
  };
  vi.mocked(getApiClient).mockResolvedValue({
    getProfile: read("profile"),
    getProfileIncome: read("income"),
    getProfileExpenses: read("expenses"),
  } as unknown as ApiClient); // only the reads are used
  const stream = await renderToReadableStream(<EstimatesSection />);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

const euros = (amount: string, locale: Locale = "es-ES"): string =>
  formatMoney(amount, "EUR", locale);
const occurrences = (html: string, text: string): number =>
  html.split(text).length - 1;
const section = (html: string, id: string): string =>
  html.split(`<section id="${id}"`)[1]?.split("</section>")[0] ?? "";

const empty: State = {
  profile: { personal: {}, values: [] },
  income: {
    ...profileFixtures.income,
    sources: [],
    exclusions: [],
    take_home: { items: [], total: null },
    review: ["no-income"],
  },
  expenses: {
    ...profileFixtures.expenses,
    reconciliation: null,
    recurring: [],
    candidates: [],
    ignored: [],
    other_spending: null,
    annual_total: null,
  },
};

const LOAN = "00000000-0000-4000-8000-000000000003";
const filled: Partial<State> = {
  profile: {
    ...profileFixtures.profile,
    personal: {
      age: 113,
      age_as_of: "2026-12-13",
      province: "08",
      community: "09",
      city: "Sabadell",
      deduction_rate: "0.2375",
    },
  },
  expenses: {
    ...profileFixtures.expenses,
    recurring: profileFixtures.expenses.recurring.map((c) =>
      c.key === LOAN
        ? {
            ...c,
            loan_terms: {
              remaining_principal: { amount: "8765.43", currency: "EUR" },
              principal_as_of: "2026-11-23",
              interest_rate: "0.0432",
              end_date: "2029-05-17",
            },
          }
        : c,
    ),
  },
};

beforeEach(() => {
  page.locale = "es-ES";
  page.hidden = false;
});

describe("estimates section", () => {
  it.each([
    ["es-ES", "Datos para tu proyección", "Sugerido", "al mes"],
    ["en-GB", "Data for your projection", "Suggested", "a month"],
  ] as const)("renders the four sections in %s", async (locale, ...texts) => {
    page.locale = locale;

    const html = await render(filled);

    for (const id of ["datos-personales", "ingresos", "gastos", "prestamos"])
      expect(section(html, id)).not.toBe("");
    for (const text of texts) expect(html).toContain(text);
    expect(html).toContain(euros("8765.43", locale));
    for (const name of [
      "Streaming Demo",
      "Luz Ejemplo",
      "Préstamo Coche Ejemplo",
      "Tienda Demo",
      "Cuota Antigua Demo",
    ])
      // the name, and its copy for screen readers in the disclosure
      expect(occurrences(html, `>${name}</span>`)).toBe(1);
    expect(section(html, "prestamos")).toContain("Préstamo Coche Ejemplo");
  });

  it("shows the manual value over the suggestion", async () => {
    const html = await render();

    const bill = section(html, "gastos").split(">Luz Ejemplo</span>")[1] ?? "";
    expect(bill.indexOf("Manual")).toBeLessThan(bill.indexOf(euros("65.00")));
    expect(bill.indexOf(euros("65.00"))).toBeLessThan(
      bill.indexOf("Sugerencia"),
    );
    expect(bill.indexOf("Sugerencia")).toBeLessThan(
      bill.indexOf(euros("58.40")),
    );
  });

  it("says what is missing when there is no data", async () => {
    const html = await render(empty);

    expect(occurrences(section(html, "datos-personales"), "Sin dato")).toBe(3);
    // the total and the three kinds of income
    expect(occurrences(section(html, "ingresos"), "Sin dato")).toBe(4);
    expect(section(html, "gastos")).toContain(
      "No se han detectado pagos en tu historial.",
    );
    expect(section(html, "prestamos")).toContain(
      "No se han detectado pagos de préstamos.",
    );
    expect(html).not.toContain("0,00");
  });

  it("states the own rate as configured for gross amounts, not as applied", async () => {
    // the salary of the fixtures is net, so no deductions are taken from it
    const html = section(await render(filled), "ingresos");

    expect(html).toContain("Tipo de deducciones para importes brutos:");
    expect(html).toContain("23,75");
    expect(html).not.toContain("aplicadas");
  });

  it("says nothing of deductions without income or a rate", async () => {
    const html = section(await render(empty), "ingresos");

    expect(html).not.toContain("aplicadas");
    expect(html).not.toContain("deducciones");
  });

  it("explains a total it cannot work out, never as zero", async () => {
    const income: IncomeEstimate = {
      ...profileFixtures.income,
      take_home: { items: [], total: null },
      review: ["missing-deductions"],
    };

    const html = section(await render({ income }), "ingresos");

    expect(html).toContain("Sin dato");
    expect(html).toContain("No se puede calcular el neto");
  });

  it.each([
    [["income"], ["ingresos"]],
    [["expenses"], ["gastos", "prestamos"]],
  ] as const)("keeps the rest when %j fails", async (failing, broken) => {
    const html = await render({}, failing);

    for (const id of ["datos-personales", "ingresos", "gastos", "prestamos"])
      expect(section(html, id).includes('role="alert"')).toBe(
        (broken as readonly string[]).includes(id),
      );
  });

  it("replaces the whole block when the profile fails", async () => {
    const html = await render({}, ["profile"]);

    expect(occurrences(html, 'role="alert"')).toBe(1);
    expect(html).not.toContain("<section");
  });

  it("offers to edit the personal data", async () => {
    const html = section(await render(filled), "datos-personales");

    expect(html).toContain("Editar");
    expect(html).not.toContain('disabled=""');
  });

  it("disables editing in privacy mode, with the reason", async () => {
    page.hidden = true;

    const html = section(await render(filled), "datos-personales");

    expect(html).toMatch(
      /<button[^>]*disabled[^>]*aria-describedby="datos-personales-title-locked"/,
    );
    expect(html).toContain("Desactiva el modo privacidad para editar.");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
  });

  const actions = (html: string, name: string): string[] =>
    [...html.matchAll(/<button[^>]*>([^<]*)<span class="sr-only">: ([^<]*)</g)]
      .filter((m) => m[2] === name)
      .map((m) => m[1] ?? "");

  it("offers to restore only what has a manual value", async () => {
    const html = await render();

    expect(actions(html, "Luz Ejemplo")).toEqual([
      "Editar",
      "Restaurar sugerencia",
    ]);
    expect(actions(html, "Streaming Demo")).toEqual(["Editar"]);
    expect(actions(html, "Salario base")).toEqual(["Editar"]);
    expect(actions(html, "Retribución variable")).toEqual(["Añadir"]);
    expect(actions(html, "Otros gastos")).toEqual(["Editar"]);
    expect(actions(html, "Préstamo Coche Ejemplo")).toEqual(["Editar"]);
    expect(actions(html, "Tienda Demo")).toEqual(["Editar"]);
  });

  it("offers to remove a manual value that nothing would replace", async () => {
    const override = {
      kind: "variable-pay",
      amount: "100.00",
      currency: "EUR",
      frequency: "annual",
      basis: "net",
      treatment: "count",
    } as const;
    const profile: FinancialProfile = {
      personal: {},
      values: [
        { key: "variable-pay", origin: "manual", suggestion: null, override },
      ],
    };

    const html = await render({ profile });

    expect(actions(html, "Retribución variable")).toEqual([
      "Editar",
      "Quitar valor manual",
    ]);
  });

  it("restores an ignored bill that has movements but no suggestion", async () => {
    const BILL = "00000000-0000-4000-8000-000000000004";
    const mock = createMockProfile();
    const row = async (html: string): Promise<string> =>
      section(html, "gastos")
        .split(">Cuota Antigua Demo</span>")[1]
        ?.split("</li></ul></div></details>")[0] ?? "";

    const before = await row(await render());
    await mock.deleteProfileValue(BILL);
    const after = await mock.getProfileExpenses();

    expect(before).toContain("Restaurar sugerencia");
    expect(before).not.toContain("Sugerencia</dt>");
    expect(before).not.toContain("Sin sugerencia");
    expect(after.ignored.map((c) => c.key)).not.toContain(BILL);
    expect(after.recurring.map((c) => c.key)).toContain(BILL);
  });

  it("locks every row in privacy mode", async () => {
    page.hidden = true;

    const html = await render();

    const buttons = [...html.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    expect(buttons.length).toBeGreaterThan(8);
    for (const button of buttons) expect(button).toContain('disabled=""');
    for (const id of ["datos-personales", "ingresos", "gastos", "prestamos"]) {
      const part = section(html, id);
      const reason = "Desactiva el modo privacidad para editar.";
      expect(occurrences(part, reason)).toBe(1);
      expect(part).toContain(`id="${id}-title-locked"`);
      for (const [button] of part.matchAll(/<button[^>]*>/g))
        expect(button).toContain(`aria-describedby="${id}-title-locked"`);
    }
    expect(html).not.toContain("Restaurar sugerencia");
    expect(html).not.toContain("<input");
  });

  it.each(["es-ES", "en-GB"] as const)(
    "leaves no private value in the markup in privacy mode (%s)",
    async (locale) => {
      page.locale = locale;
      page.hidden = true;

      const html = await render(filled);

      const amounts = JSON.stringify([profileFixtures, filled]).match(
        /\d+\.\d\d(?=")/g,
      );
      expect(amounts?.length).toBeGreaterThan(20);
      for (const amount of amounts ?? []) {
        expect(html).not.toContain(amount);
        expect(html).not.toContain(euros(amount.replace("-", ""), locale));
      }
      expect(html).not.toMatch(/\d\s*€|€\s*\d|\d\s*%/);
      for (const text of [
        "113",
        "Sabadell",
        "Barcelona",
        formatDate("2026-12-13", locale),
        formatDate("2026-11-23", locale),
        formatDate("2029-05-17", locale),
      ])
        expect(html).not.toContain(text);
      // descriptions stay, as in the movements screen
      expect(html).toContain("RECIBO LUZ EJEMPLO");
    },
  );
});
