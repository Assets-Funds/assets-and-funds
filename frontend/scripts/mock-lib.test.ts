import { describe, expect, it } from "vitest";
import {
  assertMockDatabase,
  assetFile,
  blockedIbans,
  fileFor,
  missingRoutes,
  normalizeRoute,
  rewriteLink,
} from "./mock-lib";

describe("assertMockDatabase", () => {
  it("accepts_loopback_database_ending_in_mock", () => {
    const url = "postgres://u:p@127.0.0.1:5433/aaf_mock";

    expect(assertMockDatabase(url)).toBe(url);
  });

  it.each([
    ["missing", undefined],
    ["remote_host", "postgres://u:p@db.example.com/aaf_mock"],
    ["real_database", "postgres://u:p@127.0.0.1/aaf"],
    ["host_override", "postgres://u:p@127.0.0.1/aaf_mock?host=db.example.com"],
    ["other_protocol", "mysql://u:p@127.0.0.1/aaf_mock"],
  ])("rejects_%s", (_, url) => {
    expect(() => assertMockDatabase(url)).toThrow("MOCK_DATABASE_URL");
  });
});

describe("fileFor", () => {
  it("maps_routes_to_index_files", () => {
    expect(fileFor("/")).toBe("index.html");
    expect(fileFor("/ayuda/psd2")).toBe("ayuda/psd2/index.html");
  });

  it("maps_each_query_to_its_own_deterministic_file", () => {
    const file = fileFor("/cartera?clase=cash");

    expect(file).toMatch(/^cartera\/clase-cash_[0-9a-f]{8}\.html$/);
    expect(fileFor("/cartera?clase=cash")).toBe(file);
    expect(fileFor("/cartera?clase-cash=")).not.toBe(file);
  });

  it("ignores_parameter_order_and_empty_values_after_normalising", () => {
    expect(normalizeRoute("/cartera?tipo=etf&q=&clase=cash#top")).toBe(
      "/cartera?clase=cash&tipo=etf",
    );
  });
});

describe("rewriteLink", () => {
  const captured = new Set(["/", "/cartera", "/cartera?clase=cash"]);

  it("makes_links_relative_to_the_depth_of_the_page", () => {
    expect(rewriteLink("/cartera", "/", captured)).toBe("cartera/index.html");
    expect(rewriteLink("/", "/ayuda/psd2", captured)).toBe("../../index.html");
  });

  it("keeps_the_hash_and_resolves_query_only_links", () => {
    expect(rewriteLink("/#entidad-bbva", "/cartera", captured)).toBe(
      "../index.html#entidad-bbva",
    );
    expect(rewriteLink("#main", "/cartera", captured)).toBe("#main");
    expect(rewriteLink("?clase=cash", "/cartera", captured)).toBe(
      fileFor("/cartera?clase=cash").replace("cartera/", ""),
    );
  });

  it.each([
    ["/operaciones?vista=movimientos", "?vista=movimientos&orden=amount"],
    ["/cartera?tipo=etf", "?tipo=etf&orden=name"],
  ])("stays_on_%s_when_sorting_is_not_captured", (route, href) => {
    const views = new Set([
      "/operaciones",
      "/operaciones?vista=movimientos",
      "/cartera",
      "/cartera?orden=name",
      "/cartera?tipo=etf",
    ]);

    expect(rewriteLink(href, route, views)).toBe(
      fileFor(route).replace(/^.*\//, ""),
    );
  });

  it("sends_uncaptured_views_to_the_base_page_of_the_route", () => {
    expect(rewriteLink("/cartera?pagina=9", "/", captured)).toBe(
      "cartera/index.html",
    );
  });

  it("leaves_external_links_alone", () => {
    for (const href of ["https://example.com/x", "mailto:a@example.com"])
      expect(rewriteLink(href, "/", captured)).toBe(href);
  });
});

describe("missingRoutes", () => {
  it("reports_pages_that_are_not_captured", () => {
    const pages = ["page.tsx", "(legal)/terminos/page.tsx", "nueva/page.tsx"];

    expect(missingRoutes(pages, ["/", "/terminos"])).toEqual(["/nueva"]);
  });
});

describe("blockedIbans", () => {
  it("blocks_the_iban_variable_of_every_provider", () => {
    const fixtures = [
      '[{"provider_id": "trading-212"}]',
      '{"provider_id":"ing"}',
    ];

    expect(blockedIbans(fixtures)).toEqual({
      TRADING_212_IBAN: "enc:",
      ING_IBAN: "enc:",
    });
  });
});

describe("assetFile", () => {
  it("renames_next_folders_and_unwraps_optimised_images", () => {
    expect(assetFile("/_next/static/chunks/a.css?dpl=1")).toBe(
      "assets/chunks/a.css",
    );
    expect(assetFile("/_next/image?url=%2Fbrand%2Fa.png&w=64")).toBe(
      "brand/a.png",
    );
  });
});
