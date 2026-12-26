import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatMediaType,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPercent,
  formatShortDate,
  maskMoney,
  maskQuantity,
} from "./format";

const nbsp = " ";

describe("format", () => {
  it("formats short axis dates in UTC", () => {
    expect(formatShortDate("2026-12-13", "en-GB")).toBe("13 Dec");
    expect(formatShortDate("2026-12-13", "es-ES", true)).toBe("dic 26");
    expect(formatShortDate("2025-12-13", "en-GB", true)).toBe("Dec 25");
  });
  it("groups four-digit amounts in Spanish and keeps precision", () => {
    expect(formatMoney("1234.50", "EUR", "es-ES")).toBe(`1.234,50${nbsp}€`);
    expect(formatMoney("1024310.55", "EUR", "es-ES")).toBe(
      `1.024.310,55${nbsp}€`,
    );
  });
  it("formats English amounts", () => {
    expect(formatMoney("2847315.42", "EUR", "en-GB")).toBe("€2,847,315.42");
  });
  it("uses the typographic minus", () => {
    expect(formatPercent("-0.0684", "es-ES")).toBe(`−6,84${nbsp}%`);
    expect(formatMoney("-5.00", "EUR", "en-GB")).toBe("−€5.00");
  });
  it("shows instants in Madrid time", () => {
    expect(formatDateTime("2026-12-12T20:15:00Z", "en-GB")).toContain("21:15");
  });
});

describe("formatDate", () => {
  it("keeps the calendar day whatever the time zone", () => {
    expect(formatDate("2026-12-12", "en-GB")).toBe("12 Dec 2026");
    expect(formatDate("2026-12-12", "es-ES")).toContain("12");
  });
});

describe("formatBytes", () => {
  it("picks the unit that fits", () => {
    expect(formatBytes(412876, "en-GB")).toContain("412.9");
    expect(formatBytes(412876, "es-ES")).toMatch(/412,9\skB/);
    expect(formatBytes(1536, "en-GB")).toContain("1.5");
    expect(formatBytes(12, "en-GB")).toContain("12");
  });
});

describe("maskMoney", () => {
  it("gives squares and the currency symbol", () => {
    expect(maskMoney("EUR", "es-ES")).toEqual({
      filler: "▪▪▪▪▪",
      symbol: "€",
    });
    expect(maskMoney("EUR", "en-GB")).toEqual({
      filler: "▪▪▪▪▪",
      symbol: "€",
    });
  });
  it("masks quantities with the same made-up figure", () => {
    expect(maskQuantity()).toBe("▪▪▪▪▪");
  });
});

describe("formatMediaType", () => {
  it("formatMediaType_knownTypes_readsAsFileFormat", () => {
    expect(formatMediaType("application/pdf")).toBe("PDF");
    expect(formatMediaType("text/csv")).toBe("CSV");
    expect(
      formatMediaType(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ),
    ).toBe("XLSX");
  });
});

describe("signed variations", () => {
  it("formatPercent_signed_marksGainsAndLeavesZeroBare", () => {
    expect(formatPercent("0.0684", "es-ES", true)).toBe("+6,84\u00a0%");
    expect(formatPercent("0", "es-ES", true)).toBe("0,00\u00a0%");
  });
});
