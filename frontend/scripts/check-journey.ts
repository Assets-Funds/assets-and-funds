// Runs the journey from the profile to the projection in a real browser, against the real app:
// connected to the API (Python backend and PostgreSQL) and in mock data mode.
// Usage: MOCK_DATABASE_URL=postgres://…@127.0.0.1:<port>/<name>_mock bun run test:e2e
// The database must be migrated already (`alembic upgrade head`) and have no users: it is never
// cleaned. The backend needs its environment (`uv sync --project backend`).
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import {
  chromium,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "playwright";
import {
  appEnv,
  freePort,
  ROOT,
  runNext,
  signUp,
  stop,
  waitForServer,
} from "./app-server";
import { assertMockDatabase } from "./mock-lib";

const BACKEND_BIN = join(ROOT, "../backend/.venv/bin");
const HORIZON = 10; // the one the form starts with
const SALARY = "2345";
const GOAL = "43210";
const COMPACT = /mil|bn|[km]/i; // axis labels: "20 mil €", "€20k", "1,5 M €"
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
const TEXTS = {
  "es-ES": {
    salary: "Salario base",
    edit: "Editar",
    save: "Guardar",
    restore: "Restaurar sugerencia",
    run: "Simular",
    mid: "Central (P50)",
    table: "Ver tabla anual",
    privacyOn: "Incógnito",
    privacyOff: "Ver valores",
    goal: "Objetivo",
    none: "Ninguno",
    car: "Coche",
    prices: "En precios de",
    today: "Hoy",
    rename: "Cambiar nombre",
    close: "Cerrar cuenta",
    cancel: "Cancelar",
    password: "Contraseña",
    name: "Nombre",
  },
  "en-GB": {
    salary: "Base salary",
    edit: "Edit",
    save: "Save",
    restore: "Restore suggestion",
    run: "Simulate",
    mid: "Central (P50)",
    table: "See the yearly table",
    privacyOn: "Incognito",
    privacyOff: "See values",
    goal: "Goal",
    none: "None",
    car: "Car",
    prices: "In prices of",
    today: "Today",
    rename: "Change name",
    close: "Close account",
    cancel: "Cancel",
    password: "Password",
    name: "Name",
  },
};

type Pass = {
  mode: "connected" | "mock";
  locale: keyof typeof TEXTS;
  theme: "light" | "dark";
  viewport: keyof typeof VIEWPORTS;
};

const children = new Set<ChildProcess>();

function track(child: ChildProcess): ChildProcess {
  children.add(child);
  return child;
}

async function halt(child: ChildProcess): Promise<void> {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    stop(child);
    await exited;
  }
  children.delete(child);
}

async function assertNoUsers(database: string): Promise<void> {
  const client = new Client({ connectionString: database });
  await client.connect();
  try {
    const { rowCount } = await client.query(
      'SELECT 1 FROM auth."user" LIMIT 1',
    );
    // connections created by the CLI go to the first registered user
    if (rowCount !== 0)
      throw new Error("The database has users: use an empty one");
  } finally {
    await client.end();
  }
}

// only the command is reported: the output of a failure could carry the database URL
async function aaf(env: NodeJS.ProcessEnv, ...args: string[]): Promise<string> {
  try {
    const run = promisify(execFile);
    const { stdout } = await run(join(BACKEND_BIN, "aaf"), args, { env });
    return stdout.trim();
  } catch {
    throw new Error(`aaf ${args.slice(0, 2).join(" ")} failed`);
  }
}

/** Fourteen complete months of a salary and a bill, as MyInvestor exports them. */
function movementsCsv(today: Date): string {
  const rows = ["Fecha de operación;Fecha de valor;Concepto;Importe;Divisa"];
  for (let back = 1; back <= 14; back++)
    for (const [day, concept, amount] of [
      [28, "Nomina", "2000,00"],
      [5, "Recibo electricidad", "-100,00"],
    ] as const) {
      const date = new Date(
        Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, day),
      ).toLocaleDateString("es-ES", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      });
      rows.push(`${date};${date};${concept};${amount};EUR`);
    }
  return rows.join("\n") + "\n";
}

/** Gives the signed-up user an account with movements, through the CLI of the backend. */
async function seed(
  env: NodeJS.ProcessEnv,
  claim: () => Promise<void>,
): Promise<void> {
  const connection = await aaf(
    env,
    ...["connections", "add", "myinvestor", "--channel", "file-import"],
  );
  await aaf(
    env,
    ...["accounts", "set", "--connection", connection],
    ...["cuenta-ejemplo", "Cuenta de ejemplo", "5000"],
  );
  await claim(); // the first request of the user takes the connection
  const directory = await mkdtemp(join(tmpdir(), "aaf-journey-"));
  try {
    const file = join(directory, "movements.csv");
    await writeFile(file, movementsCsv(new Date()));
    await aaf(env, "import", file, "--connection", connection);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Waits for streamed content. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(
    () =>
      !document.querySelector(
        'main[aria-busy], .animate-pulse, div[hidden][id^="S:"]',
      ),
  );
}

async function open(page: Page, url: string): Promise<void> {
  const response = await page.goto(url);
  assert.ok(response?.ok(), `${url} answered ${response?.status()}`);
  assert.equal(page.url(), url);
  await settle(page);
}

/** Reaches a control with Tab alone and checks that its focus shows. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await target.waitFor();
  const style = (): Promise<string> =>
    target.evaluate((node) => {
      const s = getComputedStyle(node);
      return `${s.boxShadow}|${s.borderColor}|${s.backgroundColor}`;
    });
  await target.evaluate((node) => (node as HTMLElement).blur());
  const before = await style();
  const focused = (): Promise<boolean> =>
    target.evaluate((node) => node === document.activeElement);
  for (let presses = 0; presses < 300 && !(await focused()); presses++)
    await page.keyboard.press("Tab");
  assert.ok(await focused(), `Tab does not reach ${target}`);
  await page.waitForTimeout(200); // colour transitions
  const outlined = await target.evaluate((node) => {
    const s = getComputedStyle(node);
    return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
  });
  assert.ok(outlined || (await style()) !== before, `No focus on ${target}`);
}

/** Clicks, types and toggles with the pointer or, in a keyboard pass, without it. */
function controls(page: Page, keyboard: boolean) {
  const press = async (target: Locator, key = "Enter"): Promise<void> => {
    if (!keyboard) return target.click();
    await tabTo(page, target);
    await page.keyboard.press(key);
  };
  const type = async (target: Locator, value: string): Promise<void> => {
    if (!keyboard) return target.fill(value);
    await tabTo(page, target); // Tab selects the text, so typing replaces it
    await page.keyboard.type(value);
  };
  return { press, type };
}

/** Every text a person or a screen reader can get from the page. */
async function exposed(page: Page): Promise<string> {
  const text = await page.evaluate(() => {
    const found: string[] = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode())
      if (!walker.currentNode.parentElement?.closest("script, style"))
        found.push(walker.currentNode.textContent ?? "");
    for (const node of document.querySelectorAll("*"))
      for (const name of [
        "aria-label",
        "aria-valuetext",
        "aria-description",
        "title",
        "alt",
        "placeholder",
      ])
        found.push(node.getAttribute(name) ?? "");
    for (const field of document.querySelectorAll<HTMLInputElement>(
      "input, textarea, select",
    ))
      found.push(field.value);
    return found.join(" | ");
  });
  return text.replace(/\s+/g, " ");
}

/** Adds the amounts the page shows: as written, compact axis labels too, and as plain decimals. */
async function remember(
  page: Page,
  locale: Pass["locale"],
  amounts: Set<string>,
): Promise<void> {
  for (const [match] of (await exposed(page)).matchAll(
    /€ ?\d(?:[\d.,]*\d)?(?:k|m|bn)?|\d(?:[\d.,]*\d)?(?: ?mil| ?M)? ?€/g,
  )) {
    const digits = match.replace(/[^\d.,]/g, "");
    const value = Number(
      locale === "es-ES"
        ? digits.replaceAll(".", "").replace(",", ".")
        : digits.replaceAll(",", ""),
    );
    if (value === 0) continue;
    amounts.add(match);
    if (!COMPACT.test(match)) amounts.add(value.toFixed(2));
  }
}

/**
 * Finds an amount only as a whole number: a plain decimal also matches with a decimal comma and
 * extra zeros, and is not mistaken for a percentage.
 */
function pattern(amount: string): RegExp {
  const escape = (text: string): string =>
    text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const decimal = /^(\d+)\.(\d\d)$/.exec(amount);
  if (decimal)
    return new RegExp(
      `(?<![\\d.,])${decimal[1]}[.,]${decimal[2]}0*(?!\\d| ?%)`,
    );
  if (amount === GOAL) return new RegExp(`(?<![\\w.,])${amount}(?!\\w)`);
  return new RegExp(`(?<![\\d.,])${escape(amount)}(?!\\d)`);
}

async function assertNoOverflow(page: Page): Promise<void> {
  const extra = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  assert.ok(extra <= 0, `${page.url()} overflows by ${extra}px`);
}

/** With privacy on, no known amount is on the page and, after a reload, none is in its HTML. */
async function assertMasked(
  page: Page,
  amounts: ReadonlySet<string>,
): Promise<void> {
  const assertNone = (content: string, where: string): void => {
    const shown = [...amounts].filter((amount) =>
      pattern(amount).test(content),
    );
    assert.deepEqual(shown, [], `Amounts in the ${where} of ${page.url()}`);
  };
  assertNone(await exposed(page), "page");
  const response = await page.reload();
  assert.ok(response && response.ok(), `${page.url()} did not reload`);
  const html = await response.text();
  assertNone(html.replace(/&nbsp;|\\u00a0/g, " ").replace(/\s+/g, " "), "HTML");
  await settle(page);
  assertNone(await exposed(page), "reloaded page");
}

/** The arrows read the chart year by year into its live region. */
async function assertChartReading(page: Page, chart: Locator): Promise<void> {
  const reading = chart.locator("xpath=..").locator('[aria-live="polite"]');
  assert.equal(await reading.textContent(), "", "The chart already reads");
  await page.keyboard.press("ArrowLeft");
  await reading.filter({ hasText: /20\d\d.*€/ }).waitFor({ timeout: 5000 });
  const first = (await reading.textContent()) ?? "";
  await page.keyboard.press("ArrowLeft");
  await reading.filter({ hasNotText: first }).waitFor({ timeout: 5000 });
  assert.match((await reading.textContent()) ?? "", /20\d\d.*€/);
}

async function journey(
  page: Page,
  origin: string,
  { mode, locale, theme, viewport }: Pass,
): Promise<void> {
  const t = TEXTS[locale];
  const keyboard = locale === "es-ES" && theme === "light";
  const { press, type } = controls(page, keyboard);
  const button = (name: string): Locator =>
    page.getByRole("button", { name, exact: true });
  const salaryButton = (action: string): Locator =>
    page.getByRole("button", {
      name: new RegExp(`^${action}\\s*: ${t.salary}$`),
    });
  const salaryRow = page.locator("#row-base-salary");
  // its buttons are inside the row's details, which start closed
  const openSalary = async (): Promise<void> => {
    if (!(await salaryRow.locator("details[open]").count()))
      await press(salaryRow.locator("summary"));
  };
  const result = page.locator('section[aria-labelledby="simulation-result"]');
  const amounts = new Set<string>();

  const profile = async (): Promise<string> => {
    await open(page, `${origin}/perfil`);
    await openSalary();
    await remember(page, locale, amounts);
    await assertNoOverflow(page);
    return salaryRow.innerText();
  };
  // each link to review opens its row, brings it into view and focuses it
  const assertReviewLinks = async (): Promise<void> => {
    const links = page.locator('a[href^="#row-"]');
    await links.first().waitFor();
    for (const link of await links.all()) {
      const href = await link.getAttribute("href");
      await press(link);
      const landed = await page
        .locator(`${href} summary`)
        .first()
        .evaluate((summary) => {
          const top = summary.getBoundingClientRect().top;
          return {
            focused: document.activeElement === summary,
            open: summary.closest("details")?.open,
            seen: top >= 0 && top < innerHeight,
          };
        });
      assert.deepEqual(
        landed,
        { focused: true, open: true, seen: true },
        `The link ${href} did not open its row`,
      );
    }
  };
  const focused = (target: Locator): Promise<boolean> =>
    target.evaluate((e) => e === document.activeElement);
  // the name and the account box open in place and give the focus back
  const assertAccountEdits = async (): Promise<void> => {
    const pencil = button(t.rename);
    const name = page.getByRole("textbox", { name: t.name, exact: true });
    await press(pencil);
    assert.ok(await focused(name), "The name field has no focus");
    const original = await name.inputValue();
    await press(button(t.cancel));
    assert.ok(await focused(pencil), "Cancel lost the focus of the name");

    for (const value of ["Nombre Nuevo", original]) {
      await press(pencil);
      await name.fill(value);
      // an open candidate row has its own
      await press(
        page
          .locator("#main > header")
          .getByRole("button", { name: t.save, exact: true }),
      );
      // the rail repeats the name, hidden at some widths
      await page.locator("#main").getByText(value, { exact: true }).waitFor();
      await name.waitFor({ state: "detached" });
      assert.ok(await focused(pencil), "Saving lost the focus of the name");
    }

    const link = button(t.close);
    await press(link);
    const password = page.getByLabel(t.password, { exact: true });
    assert.ok(await focused(password), "The password has no focus");
    await press(button(t.cancel));
    assert.ok(await focused(link), "Cancel lost the focus of the account");
  };
  const simulate = async (): Promise<{ p50: string; sent: unknown }> => {
    const answered = page.waitForResponse(
      (r) => r.url() === `${origin}/api/simulation`,
    );
    await press(button(t.run));
    const response = await answered;
    assert.ok(response.ok(), "The simulation failed");
    await page.locator('fieldset[aria-busy="true"]').waitFor({
      state: "detached",
    });
    await result.waitFor();
    await remember(page, locale, amounts);
    const p50 = await result
      .locator("dt", { hasText: t.mid })
      .locator("xpath=following-sibling::dd[1]")
      .innerText();
    return { p50, sent: response.request().postDataJSON() };
  };
  const radio = (group: string, name: string): Locator =>
    page
      .getByRole("radiogroup", { name: group, exact: true })
      .getByRole("radio", { name, exact: true });
  const chooseCar = async (): Promise<void> => {
    const car = radio(t.goal, t.car);
    if (!keyboard) return car.check();
    // nothing is checked yet, so Tab enters at "none"; the car is two arrows away
    await tabTo(page, radio(t.goal, t.none));
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    assert.ok(await car.isChecked(), "The arrows did not reach the car");
  };
  // the same day and month, so the order the browser asks for them does not matter
  const setGoal = async (): Promise<void> => {
    const year = String(new Date().getUTCFullYear() + 3);
    const date = page.locator("#simulation-target_date");
    await chooseCar();
    await press(radio(t.prices, t.today), "Space");
    await type(page.locator("#simulation-amount"), GOAL);
    if (keyboard) await type(date, `0606${year}`);
    else await date.fill(`${year}-06-06`);
    assert.equal(await date.inputValue(), `${year}-06-06`);
  };

  const original = await profile();
  await assertReviewLinks();
  await assertAccountEdits();
  assert.equal(
    await page.locator("html.dark").count(),
    theme === "dark" ? 1 : 0,
  );
  await open(page, `${origin}/simulacion`);
  const baseline = await simulate();

  // the salary the user sets stays after a reload
  await profile();
  await press(salaryButton(t.edit));
  await type(page.locator("#base-salary-amount"), SALARY);
  await press(
    page
      .getByRole("form", { name: t.salary })
      .getByRole("button", { name: t.save }),
  );
  await salaryButton(t.restore).waitFor();
  const edited = await profile();
  const written = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "EUR",
    useGrouping: "always",
  }).format(Number(SALARY));
  assert.ok(edited.includes(written), `The salary is not ${written}`);

  // changing the assumptions of a simulation does not touch the profile
  await open(page, `${origin}/simulacion`);
  const changed = await simulate();
  if (mode === "connected")
    assert.notEqual(changed.p50, baseline.p50, "P50 ignores the salary");
  await press(page.locator("#main form summary")); // the assumptions
  await type(page.locator("#simulation-inflation"), "3");
  const adjusted = await simulate();
  // the mock returns a fixture, so there only what was sent can be checked
  if (mode === "connected")
    assert.notEqual(adjusted.p50, changed.p50, "P50 ignores the inflation");
  else assert.equal((adjusted.sent as { inflation?: string }).inflation, "3");
  assert.equal(await profile(), edited, "The simulation changed the profile");

  await open(page, `${origin}/simulacion`);
  await simulate();
  await press(result.locator("summary", { hasText: t.table }), "Space");
  const rows = result.getByRole("table").locator("tbody tr");
  await rows.first().waitFor();
  assert.equal(await rows.count(), HORIZON + 1);
  const chart = result.locator('svg[role="img"]');
  assert.ok((await chart.getAttribute("aria-label"))?.trim(), "Unnamed chart");
  if (keyboard) {
    await tabTo(page, chart);
    await assertChartReading(page, chart);
  }
  await remember(page, locale, amounts);
  assert.ok(
    [...amounts].some((amount) => COMPACT.test(amount)),
    "No axis label was seen",
  );
  // a goal typed and run: privacy mode also has a field and a comparison to hide
  await setGoal();
  await simulate();
  assert.ok((await exposed(page)).includes(GOAL), "The goal was not seen");
  amounts.add(GOAL);
  await assertNoOverflow(page);
  assert.ok(
    amounts.has(written.replace(/\s/g, " ")),
    "The salary was not seen",
  );

  await press(button(t.privacyOn));
  await button(t.privacyOff).waitFor();
  await result.waitFor(); // the result stays, masked
  await assertMasked(page, amounts);
  await open(page, `${origin}/perfil`);
  await assertMasked(page, amounts);
  await assertNoOverflow(page);
  assert.ok(await button(t.rename).isDisabled(), "Privacy mode edits the name");
  await press(button(t.privacyOff));
  await button(t.privacyOn).waitFor();
  await openSalary();

  await press(salaryButton(t.restore));
  await salaryButton(t.restore).waitFor({ state: "detached" });
  assert.equal(await profile(), original, "The salary was not restored");
  console.log(
    `ok: ${mode} ${locale} ${theme} ${viewport}${keyboard ? " keyboard" : ""}`,
  );
}

async function runPass(
  browser: Browser,
  origin: string,
  session: BrowserContextOptions["storageState"],
  pass: Pass,
): Promise<void> {
  const context = await browser.newContext({
    storageState: session,
    viewport: VIEWPORTS[pass.viewport],
    locale: pass.locale,
    reducedMotion: "reduce",
  });
  try {
    await context.addCookies([
      { name: "locale", value: pass.locale, url: origin },
    ]);
    await context.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      pass.theme,
    );
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await journey(page, origin, pass);
    assert.deepEqual(errors, [], "Errors in the console");
  } finally {
    await context.close();
  }
}

function passes(mode: Pass["mode"]): Pass[] {
  return (["es-ES", "en-GB"] as const).flatMap((locale) =>
    (["light", "dark"] as const).flatMap((theme) =>
      (["desktop", "mobile"] as const).map((viewport) => ({
        mode,
        locale,
        theme,
        viewport,
      })),
    ),
  );
}

async function main(): Promise<void> {
  const database = process.env.MOCK_DATABASE_URL ?? "";
  assertMockDatabase(database);
  await assertNoUsers(database);

  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const apiPort = await freePort();
  const api = `http://127.0.0.1:${apiPort}`;
  const env = await appEnv(database, origin, {
    API_MODE: "http",
    API_BASE_URL: api,
  });
  const backendEnv: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    AAF_DATABASE_URL: database.replace(
      /^postgres(ql)?:/,
      "postgresql+asyncpg:",
    ),
  };

  const build = track(runNext(["build"], env));
  const [code] = (await once(build, "exit")) as [number | null];
  children.delete(build);
  if (code !== 0) throw new Error("next build failed");

  const startApp = async (
    appEnvironment: NodeJS.ProcessEnv,
  ): Promise<ChildProcess> => {
    const app = track(
      runNext(["start", "-H", "127.0.0.1", "-p", String(port)], appEnvironment),
    );
    await waitForServer(`${origin}/acceso`, app);
    return app;
  };

  const backend = track(
    spawn(
      join(BACKEND_BIN, "uvicorn"),
      [
        "assets_and_funds.main:app",
        ...["--host", "127.0.0.1", "--port", String(apiPort)],
        ...["--lifespan", "off"], // no daily job
      ],
      { env: backendEnv, stdio: "inherit", detached: true },
    ),
  );
  await waitForServer(`${api}/health`, backend);
  let app = await startApp(env);

  const browser = await chromium.launch();
  try {
    const signedIn = await browser.newContext();
    await signUp(signedIn, origin);
    await seed(backendEnv, async () => {
      await open(await signedIn.newPage(), `${origin}/`);
    });
    const session = await signedIn.storageState();
    await signedIn.close();

    for (const pass of passes("connected"))
      await runPass(browser, origin, session, pass);
    await halt(app);
    await halt(backend);
    // the mode is read at runtime: the same build serves the mock data
    app = await startApp({ ...env, API_MODE: "mock", API_BASE_URL: "" });
    for (const pass of passes("mock"))
      await runPass(browser, origin, session, pass);
  } finally {
    await browser.close();
  }
  console.log("16 passes");
}

const stopAll = (): void => {
  for (const child of children) stop(child);
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    stopAll();
    process.exit(1);
  });
try {
  await main();
} finally {
  stopAll();
}
