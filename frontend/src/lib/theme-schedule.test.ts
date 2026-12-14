import { describe, expect, it } from "vitest";
import { isDarkAt } from "./theme-schedule";

describe("isDarkAt", () => {
  it.each([
    ["2026-01-01T07:59:59Z", true],
    ["2026-01-01T08:00:00Z", false],
    ["2026-01-01T19:59:59Z", false],
    ["2026-01-01T20:00:00Z", true],
    ["2026-01-01T00:00:00Z", true],
  ])("%s -> %s", (iso, dark) => {
    expect(isDarkAt(new Date(iso))).toBe(dark);
  });
});
