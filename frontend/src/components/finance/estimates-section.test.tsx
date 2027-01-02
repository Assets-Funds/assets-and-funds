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

/** One row, from its id to its end. */
const row = (html: string, key: string): string => {
  const from = html.split(`<li id="row-${key}"`)[1] ?? "";
  return from.split(/<li id="row-|<\/section>/)[0] ?? "";
};
const summary = (html: string): string =>
  html.split('aria-labelledby="summary-title"')[1]?.split("</section>")[0] ??
  "";
const SECTIONS = ["datos-personales", "ingresos", "gastos"] as const;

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
  ] as const)("renders the three sections in %s", async (locale, ...texts) => {
    page.locale = locale;

    const html = await render(filled);

    for (const id of SECTIONS) expect(section(html, id)).not.toBe("");
    for (const text of texts) expect(html).toContain(text);
    expect(html).toContain(euros("8765.43", locale));
    for (const name of [
      "Streaming Demo",
      "Luz Ejemplo",
      "Préstamo Coche Ejemplo",
      "Tienda Demo",
      "Cuota Antigua Demo",
    ])
      expect(occurrences(html, `>${name}</span>`)).toBe(1);
  });

  it("lists the expenses by type, loans among them, and the excluded last", async () => {
    const html = section(await render(filled), "gastos");

    const order = [
      ">Suscripciones</h4>",
      ">Streaming Demo<",
      ">Recibos</h4>",
      ">Luz Ejemplo<",
      'id="prestamos"',
      ">Préstamos</h4>",
      ">Préstamo Coche Ejemplo<",
      ">Otros</h4>",
      ">Otros gastos<",
      ">Tienda Demo<",
      "No se cuentan (1)",
      ">Cuota Antigua Demo<",
    ].map((text) => html.indexOf(text));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(row(html, LOAN)).toContain("Capital pendiente");
    expect(row(html, LOAN)).toContain(euros("8765.43"));
  });

  it("totals the counted expenses, leaving the candidates out", async () => {
    const { recurring, candidates, other_spending, annual_total } =
      profileFixtures.expenses;
    const cents = (amount: string): number => Number(amount.replace(".", ""));
    const counted = [
      ...recurring.map((c) => c.annual!),
      other_spending!.annual!,
    ];

    const html = section(await render(), "gastos");

    expect(counted.reduce((sum, a) => sum + cents(a), 0)).toBe(
      cents(annual_total!),
    );
    expect(html).toContain(euros("13095.88"));
    for (const { key } of candidates)
      expect(row(html, key)).toContain("Ya se cuenta en Otros gastos");
    for (const { key } of recurring)
      expect(row(html, key)).not.toContain("Ya se cuenta");
  });

  it("asks to review only warnings and candidates", async () => {
    const html = await render();

    const flagged = [...html.matchAll(/<li id="row-([^"]+)"/g)]
      .map((m) => m[1]!)
      .filter((key) => row(html, key).includes("Revisar"));
    expect(flagged).toEqual([
      "base-salary",
      LOAN,
      profileFixtures.expenses.candidates[0]!.key,
    ]);
  });

  it("sums up what the simulation uses before the data", async () => {
    const html = await render();

    for (const amount of ["25200.00", "13095.88", "1008.68"])
      expect(summary(html)).toContain(euros(amount));
    expect(summary(html)).toContain('href="/simulacion"');
    expect(html.indexOf("summary-title")).toBeLessThan(
      html.indexOf('id="datos-personales"'),
    );
  });

  it("links each row to review, and only those", async () => {
    const html = summary(await render());

    expect([...html.matchAll(/href="#row-([^"]+)"/g)].map((m) => m[1])).toEqual(
      ["base-salary", LOAN, profileFixtures.expenses.candidates[0]!.key],
    );
    expect(html).toContain("Por revisar");
  });

  it.each([
    ["income", "13095.88"],
    ["expenses", "25200.00"],
  ] as const)(
    "says no data in the summary when %s fails",
    async (name, kept) => {
      const html = summary(await render({}, [name]));

      expect(html).toContain(euros(kept));
      // the failed figure and the savings that need it
      expect(html.match(/Sin dato/g)).toHaveLength(2);
    },
  );

  it("starts with every row closed and offers to add what is empty", async () => {
    const html = await render();

    expect(html).not.toMatch(/<details[^>]* open/);
    expect(row(html, "base-salary")).toContain("<details");
    expect(row(html, "variable-pay")).not.toContain("<details");
    expect(row(html, "variable-pay")).toContain("Añadir");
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

    expect(occurrences(section(html, "datos-personales"), "Sin dato")).toBe(2);
    expect(section(html, "datos-personales")).toContain("Por defecto");
    expect(summary(html).match(/Sin dato/g)).toHaveLength(3);
    expect(summary(html)).not.toContain("Por revisar");
    // the total and the three kinds of income
    expect(occurrences(section(html, "ingresos"), "Sin dato")).toBe(4);
    expect(section(html, "gastos")).toContain(
      "No se han detectado pagos en tu historial.",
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
    [["expenses"], ["gastos"]],
  ] as const)("keeps the rest when %j fails", async (failing, broken) => {
    const html = await render({}, failing);

    for (const id of SECTIONS)
      expect(section(html, id).includes('role="alert"')).toBe(
        (broken as readonly string[]).includes(id),
      );
  });

  it("replaces the whole block when the profile fails", async () => {
    const html = await render({}, ["profile"]);

    expect(occurrences(html, 'role="alert"')).toBe(1);
    for (const id of SECTIONS) expect(section(html, id)).toBe("");
    // the figures that were read stay, with no rows to link to
    expect(summary(html)).toContain(euros("25200.00"));
    expect(summary(html)).not.toContain('href="#row-');
  });

  it("offers to edit the personal data", async () => {
    const html = section(await render(filled), "datos-personales");

    expect(html).toContain("Editar");
    expect(html).not.toContain('disabled=""');
  });

  it("disables editing in privacy mode, with the reason", async () => {
    page.hidden = true;

    const page_ = await render(filled);
    const html = section(page_, "datos-personales");

    expect(html).toMatch(
      /<button[^>]*disabled[^>]*aria-describedby="edit-locked"/,
    );
    expect(page_).toContain('id="edit-locked"');
    expect(page_).toContain("Desactiva el modo privacidad para editar.");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
  });

  const actions = (html: string, name: string): string[] =>
    [
      ...html.matchAll(
        // an icon may lead the text
        /<button[^>]*>(?:<svg(?:(?!<\/svg>).)*<\/svg>)?([^<]*)<span class="sr-only">: ([^<]*)</g,
      ),
    ]
      .filter((m) => m[2] === name)
      .map((m) => m[1] ?? "");

  it("puts the edit of the personal data first, as its header shows it", async () => {
    const html = await render();

    const section = html.slice(html.indexOf('id="datos-personales"'));

    expect(section.indexOf("absolute top-0 right-0")).toBeGreaterThan(0);
    expect(section.indexOf("absolute top-0 right-0")).toBeLessThan(
      section.indexOf("<dl"),
    );
  });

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
    const before = row(await render(), BILL);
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
    expect(occurrences(html, "Desactiva el modo privacidad para editar.")).toBe(
      1,
    );
    expect(html).toContain('id="edit-locked"');
    for (const button of buttons)
      expect(button).toContain('aria-describedby="edit-locked"');
    expect(html).not.toContain("Restaurar sugerencia");
    // only the radios of the candidate, which take no value
    const inputs = [...html.matchAll(/<input[^>]*>/g)].map((m) => m[0]);
    for (const input of inputs) {
      expect(input).toContain('type="radio"');
      expect(input).toContain('disabled=""');
    }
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
