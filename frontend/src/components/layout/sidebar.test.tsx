import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import es from "../../../messages/es.json";
import { Sidebar } from "./sidebar";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "header") =>
    createTranslator({ locale: "es-ES", messages: es, namespace }),
}));

const SECTIONS = {
  "/": es.header.overview,
  "/cartera": es.header.portfolio,
  "/operaciones": es.header.operations,
  "/documentos": es.header.documents,
  "/simulacion": es.header.simulation,
};

/** Markup of the menu link to a route: its attributes and content. */
async function link(href: string): Promise<string> {
  const html = renderToStaticMarkup(await Sidebar());
  // the brand also links home, so only the menu counts
  const menu = html.slice(html.indexOf("<nav"));
  return (
    menu
      .match(/<a [^>]*>.*?<\/a>/g)
      ?.find((a) => a.includes(`href="${href}"`)) ?? ""
  );
}

describe("Sidebar", () => {
  it.each(Object.entries(SECTIONS))(
    "link_to_%s_keeps_its_name_on_the_icon_rail",
    async (href, name) => {
      const html = await link(href);

      expect(html).toContain(`title="${name}"`);
      expect(html).toContain(`<span class="max-xl:sr-only">${name}</span>`);
    },
  );

  it("current_route_is_the_only_one_marked_as_the_current_page", async () => {
    route.pathname = "/simulacion";

    const html = renderToStaticMarkup(await Sidebar());

    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(await link("/simulacion")).toContain('aria-current="page"');
  });
});
