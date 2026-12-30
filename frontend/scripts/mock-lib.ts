// Pure rules of `build-mock.ts`: which database it accepts, which routes it captures and where
// each one goes in the static site. Routes are a path plus its query, e.g. `/cartera?clase=cash`.
import { createHash } from "node:crypto";
import { posix } from "node:path";

/** Routes captured without a session. */
export const PUBLIC_ROUTES = ["/acceso", "/registro"] as const;

/** Routes captured with the session of the fictitious user. */
export const PRIVATE_ROUTES = [
  "/",
  "/cartera",
  "/operaciones",
  "/documentos",
  "/buscar",
  "/perfil",
  "/simulacion",
  "/ayuda/psd2",
  "/contacto",
  "/privacidad",
  "/terminos",
] as const;

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const ANY_ORIGIN = "http://mock.invalid";

/**
 * Checks that the URL points to a throwaway database, so the build cannot touch real data.
 *
 * @param url - Value of `MOCK_DATABASE_URL`.
 * @returns The same URL.
 * @throws When it is missing, not a loopback PostgreSQL, or its database does not end in `_mock`.
 */
export function assertMockDatabase(url: string | undefined): string {
  if (!url) throw new Error("MOCK_DATABASE_URL is required");
  const parsed = URL.parse(url);
  // the message never repeats the URL: it carries the password
  if (!parsed || !["postgres:", "postgresql:"].includes(parsed.protocol))
    throw new Error("MOCK_DATABASE_URL must be a postgres:// URL");
  if (!LOOPBACK_HOSTS.includes(parsed.hostname))
    throw new Error("MOCK_DATABASE_URL must point to a loopback host");
  // `pg` lets the query override the host
  if (parsed.search)
    throw new Error("MOCK_DATABASE_URL must not have query parameters");
  if (!/^\/[^/]+_mock$/.test(parsed.pathname))
    throw new Error("MOCK_DATABASE_URL database name must end in _mock");
  return url;
}

/**
 * Finds the pages of the app that the build would leave out.
 *
 * @param pageFiles - `page.tsx` paths relative to `src/app`.
 * @param routes - Routes the build captures.
 * @returns The routes with a page and no capture.
 */
export function missingRoutes(
  pageFiles: readonly string[],
  routes: readonly string[],
): string[] {
  return pageFiles
    .map((file) => {
      const segments = file.split("/").slice(0, -1);
      return `/${segments.filter((s) => !s.startsWith("(")).join("/")}`;
    })
    .filter((route) => !routes.includes(route));
}

/**
 * IBAN variables of every provider in the mock data, set so that `ibanOf` cannot fall back to a
 * real value: an `enc:` value without a payload counts as not configured.
 *
 * @param fixtures - Text of the fixture files.
 * @returns The variables to add to the environment of the app.
 */
export function blockedIbans(
  fixtures: readonly string[],
): Record<string, string> {
  const ids = fixtures.flatMap((text) =>
    [...text.matchAll(/"provider_id"\s*:\s*"([^"]+)"/g)].map(
      ([, id = ""]) => id,
    ),
  );
  // same variable name as `ibanOf`
  return Object.fromEntries(
    ids.map((id) => [
      `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_IBAN`,
      "enc:",
    ]),
  );
}

/**
 * One spelling for each view: sorted parameters, without the empty ones or the hash.
 *
 * @param href - Path with optional query and hash.
 * @returns The normalised route.
 */
export function normalizeRoute(href: string): string {
  const { pathname, searchParams } = new URL(href, ANY_ORIGIN);
  const query = new URLSearchParams(
    [...searchParams].filter(([, value]) => value !== ""),
  );
  query.sort();
  return query.size > 0 ? `${pathname}?${query}` : pathname;
}

/**
 * File of a route inside the site. A query gets a readable slug plus a hash, which keeps two
 * views with the same slug apart.
 *
 * @param route - Normalised route.
 * @returns Path relative to the site root.
 */
export function fileFor(route: string): string {
  const [path = "", query] = route.split("?");
  const dir = path.replace(/^\/|\/$/g, "");
  let name = "index";
  if (query) {
    const slug = decodeURIComponent(query)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60);
    const hash = createHash("sha1").update(query).digest("hex").slice(0, 8);
    name = `${slug}_${hash}`;
  }
  return posix.join(dir, `${name}.html`);
}

/**
 * Relative link between two files of the site, so it works under any base path.
 *
 * @param from - File that holds the link.
 * @param to - File it points to.
 */
export function relativePath(from: string, to: string): string {
  return posix.relative(posix.dirname(from), to);
}

/**
 * The captured view of the same path that adds no parameter of its own and keeps most of the
 * wanted ones, so sorting a tab or a filtered view stays on it. Ties go to the current page.
 */
function closestView(
  view: string,
  route: string,
  captured: ReadonlySet<string>,
): string {
  const [path = "", query] = view.split("?");
  const wanted = new URLSearchParams(query);
  let best = path;
  let kept = 0;
  for (const candidate of [route, ...captured]) {
    const [candidatePath, candidateQuery] = candidate.split("?");
    if (candidatePath !== path || !captured.has(candidate)) continue;
    const params = [...new URLSearchParams(candidateQuery)];
    if (params.length > kept && params.every(([k, v]) => wanted.get(k) === v)) {
      best = candidate;
      kept = params.length;
    }
  }
  return best;
}

/**
 * Turns a link of the app into a link of the site. A view that was not captured goes to the
 * closest one that was (see `closestView`); external links and bare anchors stay as they are.
 *
 * @param href - Value of the `href` attribute.
 * @param route - Route of the page that holds it.
 * @param captured - Normalised routes of the site.
 * @returns The new value of the attribute.
 */
export function rewriteLink(
  href: string,
  route: string,
  captured: ReadonlySet<string>,
): string {
  if (href.startsWith("#")) return href;
  const url = new URL(href, new URL(route, ANY_ORIGIN));
  if (url.origin !== ANY_ORIGIN) return href;
  const view = normalizeRoute(`${url.pathname}${url.search}`);
  const target = captured.has(view) ? view : closestView(view, route, captured);
  return relativePath(fileFor(route), fileFor(target)) + url.hash;
}

/**
 * File of a static asset inside the site. Next's `_next` folder is renamed and image
 * optimiser URLs become the original image.
 *
 * @param href - Root-relative URL of the asset.
 * @returns Path relative to the site root.
 */
export function assetFile(href: string): string {
  const url = new URL(href, ANY_ORIGIN);
  const source =
    url.pathname === "/_next/image"
      ? (url.searchParams.get("url") ?? url.pathname)
      : url.pathname;
  return decodeURIComponent(source)
    .replace(/^\/_next\/static\//, "assets/")
    .replace(/^\//, "");
}
