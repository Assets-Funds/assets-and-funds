"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/select";

/** One choice of a {@link TabBar}. */
export type Tab = {
  key: string;
  label: string;
  href: string;
  current: boolean;
};

/**
 * Section switcher: links in a row from `sm` up, and one dropdown on narrow screens, where the
 * row would wrap onto several lines. Both change the page through the URL.
 *
 * @param label - Accessible name of the switcher.
 * @param tabs - Choices, with the link each one goes to and which is current.
 */
export function TabBar({
  label,
  tabs,
}: {
  label: string;
  tabs: readonly Tab[];
}): React.JSX.Element {
  const router = useRouter();
  const current = tabs.find((t) => t.current) ?? tabs[0];
  return (
    <>
      <nav
        aria-label={label}
        className="hidden flex-wrap gap-1 border-b sm:flex"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={tab.current ? "page" : undefined}
            className="text-foreground hover:bg-muted aria-[current=page]:border-primary -mb-px border-b-2 border-transparent px-3 py-2 text-sm no-underline aria-[current=page]:font-medium"
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="sm:hidden" aria-label={label} role="group">
        <Select
          key={current?.key}
          name="vista"
          className="h-10 w-full text-base"
          defaultValue={current?.key}
          options={tabs.map((t) => ({ value: t.key, label: t.label }))}
          onChange={(key) => {
            const tab = tabs.find((t) => t.key === key);
            if (tab) router.push(tab.href, { scroll: false });
          }}
        />
      </div>
    </>
  );
}
