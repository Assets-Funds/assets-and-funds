import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The frontend is the source of the colours; the design system in `mock/` copies them
const read = (path: string): string =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const app = read("frontend/src/app/globals.css");
const mock = read("mock/tokens/colors.css");

// the mock keeps the brand blue as accent (docs/fase-5-plan-frontend.md, section 5.2)
const EXCEPTIONS = ["--accent", "--accent-foreground"];

/** Variables declared in the top-level block of a selector. */
function variables(css: string, selector: string): Map<string, string> {
  const plain = css.replace(/\/\*.*?\*\//gs, "");
  const start = plain.indexOf(`\n${selector} {`);
  const block = plain.slice(start, plain.indexOf("\n}", start));
  expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
  return new Map(
    [...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(
      ([, name = "", value = ""]) => [name, value.trim()],
    ),
  );
}

describe("design tokens of the mock", () => {
  it.each([":root", ".dark"])("match_the_frontend_in_%s", (selector) => {
    const source = variables(app, selector);
    const copy = variables(mock, selector);
    const shared = [...copy.keys()].filter(
      (name) => source.has(name) && !EXCEPTIONS.includes(name),
    );

    expect(shared.length).toBeGreaterThan(20);
    for (const name of shared)
      expect(copy.get(name), `${selector} ${name}`).toBe(source.get(name));
  });

  it("are_the_same_in_the_copy_used_from_disk", () => {
    const wrapper = read("mock/_runtime/files/tokens/colors.css.js");
    const data = /s\.fileData = (".*"); \}\)\(document/s.exec(wrapper)?.[1];

    expect(
      JSON.parse(data ?? "null"),
      "mock/_runtime/files/tokens/colors.css.js",
    ).toBe(mock);
  });
});
