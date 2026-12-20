"use client";

import { type ReactNode } from "react";

/** the outlined tag on a chart's value axis, centred on `y` */
export function AxisTag({
  x,
  y,
  width,
  color = "var(--foreground)",
  strong = true,
  hidden = false,
  children,
}: {
  /** the tag's left edge, in the chart's own units */
  x: number;
  /** the value's line; the tag is centred on it */
  y: number;
  width: number;
  /** stroke and figure; ink for a named reference, the series hue for the pointed value */
  color?: string;
  /** a quieter tag (a secondary reference) drops the weight and the stroke */
  strong?: boolean;
  /** fades the tag out, for when the pointed value sits on it */
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <g
      transform={`translate(${x}, ${y - 8})`}
      pointerEvents="none"
      style={{ opacity: hidden ? 0 : 1, transition: "opacity 150ms" }}
    >
      <rect
        width={width}
        height={16}
        fill="var(--background)"
        stroke={color}
        strokeOpacity={strong ? 0.6 : 0.2}
      />
      <text
        x={width / 2}
        y={11}
        textAnchor="middle"
        fontSize={11}
        fontWeight={strong ? 600 : 500}
        fill={color}
        fillOpacity={strong ? 1 : 0.65}
      >
        {children}
      </text>
    </g>
  );
}
