// Generates the static mock in `mock-dist/site` from the real app in mock data mode: builds and
// starts it, signs up a fictitious user, saves every page as HTML without the app scripts and
// checks that the result renders under the base path of GitHub Pages.
// Usage: MOCK_DATABASE_URL=postgres://…@127.0.0.1:<port>/<name>_mock bun run build:mock
// The database must be migrated already (`alembic upgrade head`).
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, posix, resolve } from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import {
  assertMockDatabase,
  assetFile,
  blockedIbans,
  fileFor,
  missingRoutes,
  normalizeRoute,
  PRIVATE_ROUTES,
  PUBLIC_ROUTES,
  relativePath,
  rewriteLink,
} from "./mock-lib";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "mock-dist");
const SITE = join(OUT, "site");
const SHOTS = join(OUT, "screenshots");
const BASE_PATH = "/assets-and-funds/";
const SITE_SCRIPT = "mock-site.js";
/** Shown instead of the random email of each run, so the pages do not change. */
const DEMO_EMAIL = "demo@example.com";
const MAX_PAGES = 200;
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo; // a TCP server has an address object
  server.close();
  return port;
}

/** Environment of the app: nothing is inherited, and local `.env` values are overridden. */
async function appEnv(
  database: string,
  origin: string,
): Promise<NodeJS.ProcessEnv> {
  // `ibanOf` reads the root `.env` when a variable is empty: blocked, so pages show the masked
  // IBAN of the mock data
  const fixtures = join(ROOT, "src/lib/mocks/fixtures");
  const ibans = blockedIbans(
    await Promise.all(
      (await readdir(fixtures)).map((f) => readFile(join(fixtures, f), "utf8")),
    ),
  );
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    API_MODE: "mock",
    API_BASE_URL: "",
    CONTACT_EMAIL: "",
    CASH_RATES: "",
    ...ibans,
    DATABASE_URL: database,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: origin,
  };
}

function runNext(args: string[], env: NodeJS.ProcessEnv): ChildProcess {
  return spawn(join(ROOT, "node_modules/.bin/next"), args, {
    cwd: ROOT,
    env,
    stdio: "inherit",
    detached: true, // own process group, so its workers stop with it
  });
}

function stop(child: ChildProcess): void {
  if (child.pid && child.exitCode === null && child.signalCode === null)
    process.kill(-child.pid);
}

async function waitForServer(url: string, child: ChildProcess): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (child.exitCode !== null) break;
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error("The app did not start");
}

async function newContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: DESKTOP,
    locale: "es-ES",
    colorScheme: "light",
    reducedMotion: "reduce", // charts and figures render their final state
  });
  await context.addInitScript(() => localStorage.setItem("theme", "light"));
  return context;
}

async function signUp(
  context: BrowserContext,
  origin: string,
): Promise<{ email: string; secrets: string[] }> {
  const password = randomBytes(18).toString("hex");
  const email = `demo.${randomBytes(4).toString("hex")}@example.com`;
  const response = await context.request.post(
    `${origin}/api/auth/sign-up/email`,
    {
      headers: { origin },
      data: {
        name: "Usuario de ejemplo",
        email,
        password,
      },
    },
  );
  if (!response.ok()) throw new Error(`Sign-up failed: ${response.status()}`);
  const cookies = await context.cookies();
  if (cookies.length === 0) throw new Error("Sign-up gave no session cookie");
  // what must never show up in the output
  const tokens = cookies.flatMap((c) => {
    const value = decodeURIComponent(c.value);
    return [c.name, c.value, value.split(".")[0] ?? value];
  });
  return { email, secrets: [password, ...tokens] };
}

/** Waits for streamed content, fonts and finite animations. */
async function settle(page: Page): Promise<void> {
  // content that only appears once in view
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0));
  // charts draw to the width they measure: wait until they have caught up with a resize
  await page.waitForFunction(() =>
    [
      ...document.querySelectorAll<SVGSVGElement>('svg[viewBox][width="100%"]'),
    ].every((svg) => {
      const { width } = svg.getBoundingClientRect();
      return width === 0 || Math.abs(svg.viewBox.baseVal.width - width) <= 1;
    }),
  );
  await page.waitForFunction(
    () =>
      !document.querySelector(
        'main[aria-busy], .animate-pulse, div[hidden][id^="S:"]',
      ),
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState !== "running" ||
          a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
}

async function open(page: Page, origin: string, route: string): Promise<void> {
  const response = await page.goto(origin + route, {
    waitUntil: "networkidle",
  });
  const landed = new URL(page.url()).pathname;
  if (!response?.ok() || landed !== route.split("?")[0])
    throw new Error(`${route} answered ${response?.status()} at ${landed}`);
  await settle(page);
}

/** Query-string links of a page: its tabs, views, sorting and pages. */
async function queryLinks(page: Page, origin: string): Promise<string[]> {
  const hrefs = await page
    .locator("a[href]")
    .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  return hrefs
    .map((href) => new URL(href))
    .filter(
      (u) =>
        u.origin === origin &&
        u.search !== "" &&
        !/^\/(api|_next)\//.test(u.pathname),
    )
    .map((u) => normalizeRoute(u.pathname + u.search));
}

/**
 * Charts as the app draws them on a phone. Their size and labels come from the measured width,
 * so without scripts the desktop drawing would just shrink.
 */
async function phoneCharts(page: Page): Promise<string[]> {
  const charts = page.locator('svg[viewBox][width="100%"]');
  if ((await charts.count()) === 0) return [];
  await page.setViewportSize(MOBILE);
  await settle(page);
  const drawn = await charts.evaluateAll((all) => all.map((c) => c.outerHTML));
  await page.setViewportSize(DESKTOP);
  await settle(page);
  return drawn;
}

/** Turns the live page into its static version, before links are rewritten. */
async function freeze(
  page: Page,
  notice: { href: string; label: string },
): Promise<void> {
  const charts = await phoneCharts(page);
  await page.evaluate(
    ({ href, label, charts }) => {
      document
        .querySelectorAll('svg[viewBox][width="100%"]')
        .forEach((chart, i) => {
          chart.insertAdjacentHTML("afterend", charts[i] ?? "");
          chart.setAttribute("data-mock-wide", "");
          chart.nextElementSibling?.setAttribute("data-mock-phone", "");
        });

      document
        .querySelectorAll(
          'script, template, next-route-announcer, link[rel="preload"], ' +
            'link[rel="modulepreload"], link[rel="preconnect"], input[name^="$ACTION"]',
        )
        .forEach((node) => node.remove());

      // menus that `mock-site.js` opens and closes
      for (const panel of ["settings-panel", "user-panel"])
        document
          .querySelector(`[aria-controls="${panel}"]`)
          ?.setAttribute("data-mock-panel", panel);
      for (const [icon, choice] of [
        ["sun", "light"],
        ["moon", "dark"],
        ["clock", "auto"],
      ])
        document
          .querySelector(`#settings-panel button:has(svg.lucide-${icon})`)
          ?.setAttribute("data-mock-theme", choice ?? "");

      // the tab dropdown of narrow screens needs the app: a native select takes its clicks
      document
        .querySelectorAll('nav + [role="group"]:has(> [role="combobox"])')
        .forEach((group) => {
          const select = document.createElement("select");
          select.setAttribute("data-mock-tabs", "");
          select.setAttribute("autocomplete", "off");
          select.setAttribute(
            "aria-label",
            group.getAttribute("aria-label") ?? "",
          );
          group.previousElementSibling?.querySelectorAll("a").forEach((tab) => {
            const option = document.createElement("option");
            option.textContent = tab.textContent;
            option.setAttribute("value", tab.getAttribute("href") ?? "");
            if (tab.hasAttribute("aria-current"))
              option.setAttribute("selected", "");
            select.append(option);
          });
          group
            .querySelector('[role="combobox"]')
            ?.setAttribute("aria-hidden", "true");
          group.classList.add("relative");
          group.prepend(select);
        });

      document.querySelectorAll("form").forEach((form) => {
        form.removeAttribute("action");
        form.removeAttribute("method");
      });
      document
        .querySelectorAll(
          // the pause switch of the animated background works with CSS alone
          "button:not([data-mock-panel], [data-mock-theme]), " +
            "input:not([data-drift-pause]), select:not([data-mock-tabs]), textarea",
        )
        .forEach((control) => {
          // without its `disabled:` variants the control keeps its look
          if (!control.hasAttribute("disabled"))
            control.classList.remove(
              ...[...control.classList].filter((c) => c.includes("disabled:")),
            );
          control.setAttribute("disabled", "");
          control.setAttribute("data-mock-off", "");
        });

      const style = document.createElement("style");
      style.textContent =
        "[data-mock-off]{cursor:not-allowed!important}" +
        "[data-mock-tabs]{position:absolute;inset:0;width:100%;opacity:0;font-size:16px;cursor:pointer}" +
        "[data-mock-tabs]:focus-visible~[role=combobox]{outline:2px solid var(--ring)}" +
        "@media (max-width:639px){[data-mock-wide]{display:none!important}}" +
        "@media (min-width:640px){[data-mock-phone]{display:none!important}}";
      document.head.append(style);

      const banner = document.createElement("p");
      banner.setAttribute(
        "style",
        "padding:4px 16px;text-align:center;font-size:12px;background:var(--muted);" +
          "color:var(--muted-foreground);border-bottom:1px solid var(--border)",
      );
      banner.append("Copia estática de demostración con datos ficticios. ");
      const link = document.createElement("a");
      link.href = href;
      link.textContent = label;
      link.style.textDecoration = "underline";
      banner.append(link);
      document.body.prepend(banner);
    },
    { ...notice, charts },
  );
}

/** Downloads a stylesheet, font or image, and whatever a stylesheet points to. */
async function saveAsset(
  context: BrowserContext,
  origin: string,
  href: string,
  saved: Set<string>,
): Promise<string> {
  const file = assetFile(href);
  if (saved.has(file)) return file;
  saved.add(file);
  const response = await context.request.get(origin + href);
  if (!response.ok()) throw new Error(`Asset ${href}: ${response.status()}`);
  let body: Buffer | string = await response.body();
  if (file.endsWith(".css")) {
    let css = body.toString("utf8");
    for (const [match, , target = ""] of css.matchAll(
      /url\((["']?)([^)"']+)\1\)/g,
    )) {
      if (target.startsWith("data:") || target.startsWith("#")) continue;
      const url = new URL(target, origin + href);
      const nested = await saveAsset(context, origin, url.pathname, saved);
      css = css.replaceAll(match, `url("${relativePath(file, nested)}")`);
    }
    body = css;
  }
  await mkdir(dirname(join(SITE, file)), { recursive: true });
  await writeFile(join(SITE, file), body);
  return file;
}

/** Points every link and asset of the page at the files of the site and serialises it. */
async function serialise(
  page: Page,
  context: BrowserContext,
  origin: string,
  route: string,
  captured: ReadonlySet<string>,
  saved: Set<string>,
): Promise<string> {
  const file = fileFor(route);
  const refs = await page.evaluate(() => ({
    links: [
      ...document.querySelectorAll("a[href], [data-mock-tabs] option"),
    ].map((n) => n.getAttribute("href") ?? n.getAttribute("value") ?? ""),
    assets: [
      ...[...document.querySelectorAll("link[href]")].map(
        (n) => n.getAttribute("href") ?? "",
      ),
      ...[...document.querySelectorAll("img[src], source[src]")].map(
        (n) => n.getAttribute("src") ?? "",
      ),
      ...[...document.querySelectorAll("[srcset]")].flatMap((n) =>
        (n.getAttribute("srcset") ?? "")
          .split(",")
          .map((part) => part.trim().split(" ")[0] ?? ""),
      ),
    ],
  }));
  const links = Object.fromEntries(
    refs.links.map((href) => [href, rewriteLink(href, route, captured)]),
  );
  const assets: Record<string, string> = {};
  for (const href of new Set(refs.assets)) {
    if (!href.startsWith("/") || href.startsWith("//")) continue;
    const asset = await saveAsset(context, origin, href, saved);
    assets[href] = relativePath(file, asset);
  }
  await page.evaluate(
    ({ links, assets, script }) => {
      const swap = (
        node: Element,
        name: string,
        map: Record<string, string>,
      ) => {
        const value = node.getAttribute(name);
        if (value !== null && value in map)
          node.setAttribute(name, map[value] ?? "");
      };
      document
        .querySelectorAll("a[href]")
        .forEach((a) => swap(a, "href", links));
      document
        .querySelectorAll("[data-mock-tabs] option")
        .forEach((o) => swap(o, "value", links));
      document
        .querySelectorAll("link[href]")
        .forEach((n) => swap(n, "href", assets));
      document.querySelectorAll("[src]").forEach((n) => swap(n, "src", assets));
      document.querySelectorAll("[srcset]").forEach((n) => {
        const parts = (n.getAttribute("srcset") ?? "")
          .split(",")
          .map((part) => {
            const [url = "", ...rest] = part.trim().split(" ");
            return [assets[url] ?? url, ...rest].join(" ");
          });
        n.setAttribute("srcset", parts.join(", "));
      });
      const tag = document.createElement("script");
      tag.setAttribute("src", script);
      document.head.prepend(tag);
    },
    { links, assets, script: relativePath(file, SITE_SCRIPT) },
  );
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  return `<!doctype html>\n${html}\n`;
}

/** Saves every seed route and the query views linked from them. Returns the secrets used. */
// the published mock shows a result, simulated before the page is frozen. The mock keeps the
// fixture's goal price (1.500.000 at the goal date's prices), so the form asks for that goal
async function simulate(page: Page): Promise<void> {
  const choose = async (field: string, option: string): Promise<void> => {
    await page.locator(`#simulation-${field}`).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  await choose("kind", "Vivienda");
  await page.fill("#simulation-amount", "1500000");
  await page.fill("#simulation-target_date", "2029-12-31");
  await choose("price_basis", "Precios de la fecha del objetivo");
  await choose("home_payment", "El precio completo");
  await choose("horizon", "10 años");
  await page.getByRole("button", { name: "Simular", exact: true }).click();
  await page.locator("#simulation-result").waitFor();
  await settle(page);
}

async function capture(
  browser: Browser,
  origin: string,
): Promise<{ pages: string[]; secrets: string[] }> {
  const signedOut = await newContext(browser);
  const signedIn = await newContext(browser);
  const { email, secrets } = await signUp(signedIn, origin);
  const isPublic = (route: string): boolean =>
    (PUBLIC_ROUTES as readonly string[]).includes(route);
  const pageOf = async (route: string): Promise<[Page, BrowserContext]> => {
    const context = isPublic(route) ? signedOut : signedIn;
    const page = context.pages()[0] ?? (await context.newPage());
    await open(page, origin, route);
    return [page, context];
  };

  const seeds: string[] = [...PRIVATE_ROUTES, ...PUBLIC_ROUTES];
  const captured = new Set(seeds);
  for (const route of seeds) {
    const [page] = await pageOf(route);
    for (const view of await queryLinks(page, origin)) captured.add(view);
  }
  if (captured.size > MAX_PAGES)
    throw new Error(`${captured.size} pages exceed the limit of ${MAX_PAGES}`);

  const saved = new Set<string>();
  for (const route of captured) {
    const [page, context] = await pageOf(route);
    if (route === "/simulacion") await simulate(page);
    await freeze(
      page,
      isPublic(route)
        ? { href: "/", label: "Ver el resumen" }
        : { href: "/acceso", label: "Ver la pantalla de acceso" },
    );
    const html = await serialise(page, context, origin, route, captured, saved);
    await mkdir(dirname(join(SITE, fileFor(route))), { recursive: true });
    await writeFile(
      join(SITE, fileFor(route)),
      html.replaceAll(email, DEMO_EMAIL),
    );
    console.log(`captured ${route} -> ${fileFor(route)}`);
  }
  await copyFile(join(ROOT, "scripts", SITE_SCRIPT), join(SITE, SITE_SCRIPT));
  await signedOut.close();
  await signedIn.close();
  return { pages: [...captured], secrets: [email, ...secrets] };
}

/** Serves the site under the base path, as GitHub Pages does. */
async function serve(): Promise<{ server: Server; base: string }> {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://site");
    const file = join(
      SITE,
      decodeURIComponent(pathname.slice(BASE_PATH.length)),
    );
    const inside = pathname.startsWith(BASE_PATH) && file.startsWith(SITE);
    readFile(inside && file.endsWith("/") ? join(file, "index.html") : file)
      .then((body) => {
        if (!inside) throw new Error("outside the site");
        response.writeHead(200, {
          "content-type": CONTENT_TYPES[extname(file)] ?? "text/html",
        });
        response.end(body);
      })
      .catch(() => response.writeHead(404).end());
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo; // a TCP server has an address object
  return { server, base: `http://127.0.0.1:${port}${BASE_PATH}` };
}

/** Opens one page of the site and lists what is wrong with it. */
async function checkPage(
  context: BrowserContext,
  base: string,
  route: string,
  screenshot?: string,
): Promise<string[]> {
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
  page.on("request", (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith("data:"))
      problems.push(`non-local request: ${r.url()}`);
  });
  page.on("requestfailed", (r) => problems.push(`failed request: ${r.url()}`));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`${r.status()}: ${r.url()}`);
  });
  await page.goto(base + fileFor(route), { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const main = page.locator("main").first();
  if (!(await main.isVisible()) || (await main.innerText()).trim() === "")
    problems.push("no visible content in <main>");
  const hrefs = await page
    .locator("a[href]")
    .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  for (const href of hrefs) {
    const url = new URL(href);
    if (url.host !== new URL(base).host) continue;
    const file = decodeURIComponent(url.pathname.slice(BASE_PATH.length));
    if (!url.pathname.startsWith(BASE_PATH) || !existsSync(join(SITE, file)))
      problems.push(`broken link: ${url.pathname}`);
  }
  if (screenshot)
    await page.screenshot({ path: join(SHOTS, screenshot), fullPage: true });
  await page.close();
  return problems.map((p) => `${route}: ${p}`);
}

/** Choosing another view in the dropdown of a narrow screen opens its page. */
async function checkPhoneTabs(
  context: BrowserContext,
  base: string,
): Promise<string[]> {
  const page = await context.newPage();
  await page.goto(base + fileFor("/operaciones"));
  const tabs = page.locator("[data-mock-tabs]");
  const view = await tabs.locator("option").nth(1).getAttribute("value");
  const target = new URL(view ?? "", page.url()).href;
  const start = page.url();
  await tabs.selectOption(view ?? "");
  const opened = await page
    .waitForURL(target, { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  await page.close();
  return opened && target !== start
    ? []
    : ["/operaciones: the phone tabs do not open the chosen view"];
}

async function checkSite(
  browser: Browser,
  pages: readonly string[],
  secrets: readonly string[],
): Promise<void> {
  const problems: string[] = [];
  const seeds: readonly string[] = [...PRIVATE_ROUTES, ...PUBLIC_ROUTES];
  const { server, base } = await serve();
  await mkdir(SHOTS, { recursive: true });
  try {
    for (const mode of ["light", "dark", "mobile"]) {
      const context = await browser.newContext({
        viewport: mode === "mobile" ? MOBILE : DESKTOP,
        locale: "es-ES",
      });
      if (mode === "dark")
        await context.addInitScript(() =>
          localStorage.setItem("mock-theme", "dark"),
        );
      for (const route of mode === "light" ? pages : seeds) {
        const name = seeds.includes(route)
          ? `${route.slice(1).replaceAll("/", "-") || "resumen"}-${mode}.png`
          : undefined;
        problems.push(...(await checkPage(context, base, route, name)));
      }
      if (mode === "mobile")
        problems.push(...(await checkPhoneTabs(context, base)));
      await context.close();
    }
  } finally {
    server.close();
  }

  const simulation = await readFile(join(SITE, fileFor("/simulacion")), "utf8");
  for (const [name, mark] of [
    ["result heading", 'id="simulation-result"'],
    ["chart", 'data-series="P50"'],
    ["table", "<table"],
  ] as const)
    if (!simulation.includes(mark))
      problems.push(`/simulacion: no simulation ${name}`);

  for (const file of await readdir(SITE, { recursive: true })) {
    if (![".html", ".css", ".js"].includes(extname(file))) continue;
    const text = await readFile(join(SITE, file), "utf8");
    if (secrets.some((secret) => text.includes(secret)))
      problems.push(`${posix.normalize(file)}: session data in the output`);
    if (/\b(localhost|127\.0\.0\.1)\b/.test(text))
      problems.push(`${posix.normalize(file)}: localhost URL in the output`);
  }
  if (problems.length > 0)
    throw new Error(
      `Render check failed:\n${[...new Set(problems)].join("\n")}`,
    );
}

async function main(): Promise<void> {
  const started = Date.now();
  const database = assertMockDatabase(process.env.MOCK_DATABASE_URL);
  const pageFiles = (
    await readdir(join(ROOT, "src/app"), { recursive: true })
  ).filter((f) => posix.basename(f) === "page.tsx");
  const missing = missingRoutes(pageFiles, [
    ...PRIVATE_ROUTES,
    ...PUBLIC_ROUTES,
  ]);
  if (missing.length > 0)
    throw new Error(`Add to mock-lib.ts the routes: ${missing.join(", ")}`);

  await rm(OUT, { recursive: true, force: true });
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const env = await appEnv(database, origin);

  let app: ChildProcess | undefined;
  // a signal would leave the detached build or server running
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => {
      if (app) stop(app);
      process.exit(1);
    });
  app = runNext(["build"], env);
  const [code] = await once(app, "exit");
  if (code !== 0) throw new Error("next build failed");

  app = runNext(["start", "-H", "127.0.0.1", "-p", String(port)], env);
  const browser = await chromium.launch();
  try {
    await waitForServer(`${origin}/acceso`, app);
    const { pages, secrets } = await capture(browser, origin);
    stop(app); // the check must not be able to reach the app
    await checkSite(browser, pages, secrets);
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log(`Mock ready: ${pages.length} pages in ${SITE} (${seconds} s)`);
  } finally {
    await browser.close();
    stop(app);
  }
}

await main();
