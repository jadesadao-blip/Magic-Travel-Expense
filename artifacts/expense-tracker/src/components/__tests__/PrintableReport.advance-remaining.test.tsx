/**
 * Tests for the "Advance Remaining" summary card in PrintableReport.tsx
 * (~196–229) — the third advance card in the PDF/Excel export users actually
 * file.
 *
 * The card answers "how much advance cash is left" and turns red when the
 * trip has overspent its advance. Two things were previously unverified and
 * could silently mislead a filed report:
 *
 *  1. The displayed value. It prefers `summary.remainingAdvanceLak` and, when
 *     that is absent, falls back to `(advanceAmountLak ?? 0) - totalSpent`.
 *     If either path drifts, the report understates remaining cash.
 *  2. The negative/red styling. The card must render red (#c00 -> jsdom
 *     "rgb(204, 0, 0)") when the remaining figure is negative, including on
 *     the fallback path — otherwise an overspend reads as a calm black number.
 *
 * These tests assert the value math on both the primary and fallback paths and
 * lock in the red-vs-black styling for positive and negative remainders.
 *
 * Implementation notes:
 *  - The component renders WITHOUT an i18n provider, resolving to the default
 *    Lao copy; the card label embeds the ASCII fragment "(Advance Remaining)"
 *    which we use to locate it without depending on Lao-character encoding.
 *  - The kip glyph "₭" is U+20AD; matched via "\u20AD" to avoid source-file
 *    encoding drift. fmtMoney prints kip with Intl.NumberFormat("en-LA")
 *    (comma grouping) plus a trailing " ₭"; parseKip recovers the signed
 *    integer immediately preceding the first "₭" and strips commas.
 *  - jsdom serializes the inline `color: "#c00"` as "rgb(204, 0, 0)" and
 *    `color: "#111"` as "rgb(17, 17, 17)"; we assert against those.
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import type { TripSummary as TripSummaryShape } from "@workspace/api-client-react";

import PrintableReport from "../PrintableReport";

const KIP = "\u20AD";
const RED = "rgb(204, 0, 0)";
const BLACK = "rgb(17, 17, 17)";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/**
 * Builds a minimal TripSummary carrying only the fields the advance-cash
 * summary section reads. `totalAdvanceLak` / `remainingAdvanceLak` /
 * `advanceAmountLak` are passed through `overrides` so each test controls
 * exactly which path (primary vs fallback) the card takes.
 */
function makeSummary(overrides: Partial<TripSummaryShape>): TripSummaryShape {
  return {
    tripId: 42,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 0,
    totalSpent: 0,
    balance: 0,
    balanceType: "BALANCED" as const,
    categories: [],
    days: [],
    ...overrides,
  } as TripSummaryShape;
}

function renderReport(overrides: Partial<TripSummaryShape>) {
  return render(<PrintableReport summary={makeSummary(overrides)} />);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Recovers the signed integer kip amount preceding the first "₭"; null if none. */
function parseKip(text: string): number | null {
  const re = new RegExp(`(-?[\\d,]+)\\s*${KIP}`);
  const m = text.match(re);
  if (!m) return null;
  return Number(m[1].replace(/,/g, ""));
}

/**
 * Locates the Advance Remaining card's VALUE element (the sibling div after the
 * label). The label div embeds the ASCII fragment "(Advance Remaining)".
 */
function advanceRemainingValue(container: HTMLElement): HTMLElement {
  const label = Array.from(container.querySelectorAll("div")).find(
    (d) =>
      d.children.length === 0 &&
      (d.textContent ?? "").includes("(Advance Remaining)"),
  );
  if (!label) throw new Error("Advance Remaining label not found");
  const value = label.nextElementSibling;
  if (!(value instanceof HTMLElement)) {
    throw new Error("Advance Remaining value element not found");
  }
  return value;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PrintableReport — Advance Remaining card", () => {
  it("shows remainingAdvanceLak (totalAdvance - spent) on the primary path, styled black when positive", () => {
    // 10,000,000 advance - 6,000,000 spent = 4,000,000 remaining.
    const { container } = renderReport({
      totalAdvanceLak: 10_000_000,
      totalSpent: 6_000_000,
      remainingAdvanceLak: 4_000_000,
    });

    const value = advanceRemainingValue(container);
    expect(parseKip(value.textContent ?? "")).toBe(4_000_000);
    expect(value.style.color).toBe(BLACK);
  });

  it("turns red when remainingAdvanceLak is negative (advance overspent)", () => {
    const { container } = renderReport({
      totalAdvanceLak: 10_000_000,
      totalSpent: 12_000_000,
      remainingAdvanceLak: -2_000_000,
    });

    const value = advanceRemainingValue(container);
    expect(parseKip(value.textContent ?? "")).toBe(-2_000_000);
    expect(value.style.color).toBe(RED);
  });

  it("falls back to advanceAmountLak - totalSpent when remainingAdvanceLak is absent", () => {
    // No remainingAdvanceLak / totalAdvanceLak: section still renders because
    // advanceAmountLak is present, and the card computes 10M - 6M = 4M.
    const { container } = renderReport({
      advanceAmountLak: 10_000_000,
      totalSpent: 6_000_000,
    });

    const value = advanceRemainingValue(container);
    expect(parseKip(value.textContent ?? "")).toBe(4_000_000);
    expect(value.style.color).toBe(BLACK);
  });

  it("falls back to totalAdvanceLak - totalSpent when remainingAdvanceLak and advanceAmountLak are absent", () => {
    // Mirrors the Total Advance card, which prefers totalAdvanceLak. Without
    // this preference the remainder would understate as (0 - totalSpent).
    const { container } = renderReport({
      totalAdvanceLak: 10_000_000,
      totalSpent: 6_000_000,
    });

    const value = advanceRemainingValue(container);
    expect(parseKip(value.textContent ?? "")).toBe(4_000_000);
    expect(value.style.color).toBe(BLACK);
  });

  it("turns red on the fallback path when advanceAmountLak - totalSpent is negative", () => {
    // Regression guard: the red styling must derive from the SAME computed
    // remainder as the displayed value, not from `remainingAdvanceLak ?? 0`.
    // Otherwise a negative fallback (overspend) would render in calm black.
    const { container } = renderReport({
      advanceAmountLak: 8_000_000,
      totalSpent: 11_000_000,
    });

    const value = advanceRemainingValue(container);
    expect(parseKip(value.textContent ?? "")).toBe(-3_000_000);
    expect(value.style.color).toBe(RED);
  });
});
