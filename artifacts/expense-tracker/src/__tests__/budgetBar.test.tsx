/**
 * Unit tests for the BudgetBar component.
 * Source: artifacts/expense-tracker/src/components/BudgetBar.tsx
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * BudgetBar drives three silent visual outcomes based on arithmetic:
 *   • which CSS color class is applied  (bg-primary / bg-amber-500 / bg-destructive)
 *   • what percentage width is rendered
 *   • whether the bar renders at all    (null when planned is falsy)
 *
 * No tests previously covered the edge cases that control these outcomes.
 * A wrong calculation here shows misleading budget information without any
 * console error or thrown exception.
 *
 * Covered
 *   ✓ actual=0, planned>0  → renders, color=bg-primary (0% is below threshold)
 *   ✓ actual===planned (100%) → renders amber, NOT bg-destructive (equal is not "over")
 *   ✓ actual just below 80% threshold → color=bg-primary
 *   ✓ actual at exactly 80% threshold → color=bg-amber-500
 *   ✓ actual > planned     → renders at 100%, color=bg-destructive
 *   ✓ planned=null         → renders nothing
 *   ✓ planned=0            → renders nothing
 *   ✓ planned<0            → renders nothing
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom";
import { BudgetBar } from "@/components/BudgetBar";

// ── Renders nothing when planned is falsy ─────────────────────────────────────

describe("BudgetBar — renders nothing when planned is falsy", () => {
  it("renders nothing when planned is null", () => {
    const { container } = render(
      <BudgetBar actual={500_000} planned={null} testId="test" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when planned is 0", () => {
    const { container } = render(
      <BudgetBar actual={0} planned={0} testId="test" />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders nothing when planned is negative", () => {
    const { container } = render(
      <BudgetBar actual={0} planned={-1} testId="test" />,
    );
    expect(container.firstChild).toBeNull();
  });
});

// ── Color class and width when planned is a positive value ────────────────────

describe("BudgetBar — color class and fill width", () => {
  it("uses bg-primary and 0% width when actual is 0 and planned is positive", () => {
    const { getByTestId } = render(
      <BudgetBar actual={0} planned={1_000_000} testId="zero-actual" />,
    );
    const wrapper = getByTestId("budget-bar-zero-actual");
    const fill = getByTestId("budget-bar-fill-zero-actual");
    expect(wrapper).toBeInTheDocument();
    expect(fill).toBeInTheDocument();
    expect(fill.className).toContain("bg-primary");
    expect(fill).toHaveStyle({ width: "0%" });
  });

  it("uses bg-primary when actual is just below the 80% threshold", () => {
    // 799,990 / 1,000,000 = 79.999% — below the amber threshold
    const { getByTestId } = render(
      <BudgetBar actual={799_990} planned={1_000_000} testId="below-amber" />,
    );
    const fill = getByTestId("budget-bar-fill-below-amber");
    expect(fill.className).toContain("bg-primary");
    expect(fill.className).not.toContain("bg-amber-500");
  });

  it("uses bg-amber-500 when actual is exactly at the 80% threshold", () => {
    // 800,000 / 1,000,000 = 80% — the >= 80 branch fires
    const { getByTestId } = render(
      <BudgetBar actual={800_000} planned={1_000_000} testId="amber" />,
    );
    const fill = getByTestId("budget-bar-fill-amber");
    expect(fill.className).toContain("bg-amber-500");
    expect(fill).toHaveStyle({ width: "80%" });
  });

  it("uses bg-amber-500 (not bg-destructive) when actual equals planned (100%, not over)", () => {
    // actual === planned → over=false, pct=100 ≥ 80 → amber; must NOT be destructive
    const { getByTestId } = render(
      <BudgetBar actual={5_000_000} planned={5_000_000} testId="exact" />,
    );
    const fill = getByTestId("budget-bar-fill-exact");
    expect(fill.className).toContain("bg-amber-500");
    expect(fill.className).not.toContain("bg-destructive");
    expect(fill).toHaveStyle({ width: "100%" });
  });

  it("uses bg-destructive and caps at 100% width when actual exceeds planned", () => {
    const { getByTestId } = render(
      <BudgetBar actual={1_500_000} planned={1_000_000} testId="over" />,
    );
    const fill = getByTestId("budget-bar-fill-over");
    expect(fill.className).toContain("bg-destructive");
    expect(fill).toHaveStyle({ width: "100%" });
  });

  it("uses bg-destructive when actual is exactly one unit above planned", () => {
    const { getByTestId } = render(
      <BudgetBar actual={1_000_001} planned={1_000_000} testId="one-over" />,
    );
    const fill = getByTestId("budget-bar-fill-one-over");
    expect(fill.className).toContain("bg-destructive");
  });
});

// ── Size prop ─────────────────────────────────────────────────────────────────

describe("BudgetBar — size prop", () => {
  it("applies h-2 height classes by default (md size)", () => {
    const { getByTestId } = render(
      <BudgetBar actual={500_000} planned={1_000_000} testId="md" />,
    );
    expect(getByTestId("budget-bar-md").className).toContain("h-2");
  });

  it("applies h-1.5 height classes when size=sm", () => {
    const { getByTestId } = render(
      <BudgetBar actual={500_000} planned={1_000_000} size="sm" testId="sm" />,
    );
    expect(getByTestId("budget-bar-sm").className).toContain("h-1.5");
  });
});
