"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** One way of splitting the portfolio. */
export type MixView = {
  key: string;
  label: string;
  content: React.ReactNode;
};

/**
 * A single card that shows one split of the portfolio at a time, chosen with a selector.
 *
 * @param title - Card heading.
 * @param groupLabel - Accessible name of the selector.
 * @param views - Splits to offer; with only one there is no selector.
 */
export function MixCard({
  title,
  groupLabel,
  views,
}: {
  title: string;
  groupLabel: string;
  views: readonly MixView[];
}): React.JSX.Element {
  const [key, setKey] = useState(views[0]?.key);
  const current = views.find((v) => v.key === key) ?? views[0];
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle className="font-serif text-2xl">{title}</CardTitle>
        {views.length > 1 && (
          <div
            role="group"
            aria-label={groupLabel}
            className="flex flex-wrap items-center gap-1"
          >
            {views.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={v === current}
                onClick={() => setKey(v.key)}
                className="focus-visible:outline-ring text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-foreground h-7 border-b-2 border-transparent px-2 text-xs outline-offset-2 transition-colors focus-visible:outline-2 aria-pressed:font-medium"
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
      </CardHeader>
      {/* the key resets the pinned slice when the split changes */}
      <CardContent key={current?.key}>{current?.content}</CardContent>
    </Card>
  );
}
