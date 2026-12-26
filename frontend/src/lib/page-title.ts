import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

/**
 * Tab title of a page, completed by the template of the root layout.
 *
 * @param namespace - Message namespace of the page.
 * @param key - Message holding the title.
 * @returns The page metadata.
 */
export async function pageTitle(
  namespace: string,
  key = "title",
): Promise<Metadata> {
  const t = await getTranslations(namespace);
  return { title: t(key) };
}
