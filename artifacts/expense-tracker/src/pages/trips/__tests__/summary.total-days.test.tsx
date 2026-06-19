/**
 * Component-level tests for the totalDays calculation and "ມື້" label in TripSummary.
 *
 * The trip date-range block (summary.tsx, lines 269–282) computes:
 *
 *   totalDays = differenceInCalendarDays(endDate, startDate) + 1
 *
 * and renders the result as:
 *
 *   ({totalDays} ມື້)
 *
 * alongside the formatted date range. Both ends of the interval are included
 * (inclusive day count), so Jan 15 → Jan 20 = 6 days.
 *
 * Note: Lao characters are matched via their Unicode code points (U+0EA1 U+0EB7
 * U+0EC9) to avoid source-file encoding mismatches. Because the day count and
 * label are rendered in separate JSX expressions inside one <span> (producing
 * multiple text nodes), assertions use document.body.textContent rather than
 * testing-library text matchers.
 *
 * What is covered:
 *  - Jan 15 → Jan 20 renders as "6 ມື้"
 *  - Single-day trip (same start and end) renders as "1 ມื้"
 *  - "ມື้" label is present when both dates are supplied
 *  - "ມື้" label is absent when only one date is provided (null totalDays path)
 *  - A 31-day span (Jan 1 → Jan 31) renders as "31 ມື้"
 *  - A cross-month span (Jan 28 → Feb 3) renders as "7 ມື้"
 *  - A cross-year span (Dec 28 → Jan 3) renders as "7 ມື้"
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  TripSummary as TripSummaryShape,
  Trip,
} from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Lao "ມື້" encoded as Unicode escape sequences to avoid source-encoding drift.
// Code points verified from summary.tsx line 277: U+0EA1 ມ  U+0EB7 ື  U+0EC9 ້
// ---------------------------------------------------------------------------
const LAO_DAY = "\u0EA1\u0EB7\u0EC9";

// ---------------------------------------------------------------------------
// Spy functions defined before vi.mock() so the factory closure captures them.
// ---------------------------------------------------------------------------

const mockUseGetTripSummary = vi.fn();
const mockUseGetTrip = vi.fn();

// ---------------------------------------------------------------------------
// Module mocks — registered before component import so vi.mock hoisting works.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42/summary", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: (...args: unknown[]) => mockUseGetTripSummary(...args),
  useGetTrip: (...args: unknown[]) => mockUseGetTrip(...args),
  useGetCurrentUser: () => ({ data: { id: 1, role: "EMPLOYEE" } }),
  useTransitionTripStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
  getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetCurrentUserQueryKey: () => ["currentUser"],
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/components/PrintableReport", () => ({
  default: () => null,
}));

vi.mock("@/components/PerDiemSection", () => ({
  default: () => null,
}));

vi.mock("@/lib/storage", () => ({
  storageUrl: (path: string) => `/api/storage${path}`,
}));

vi.mock("lucide-react", () => ({
  ArrowLeft: () => null,
  Download: () => null,
  Receipt: () => null,
  Send: () => null,
  Loader2: () => null,
  MapPin: () => null,
  Calendar: () => null,
  Users: () => null,
  TrendingUp: () => null,
  FileX: () => null,
  AlertTriangle: () => null,
  FileText: () => null,
  FileSpreadsheet: () => null,
  ChevronDown: () => null,
  ChevronUp: () => null,
  Banknote: () => null,
}));

// ---------------------------------------------------------------------------
// Import the component AFTER mocks are registered.
// ---------------------------------------------------------------------------

import TripSummary from "../summary";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTrip(startDate: string | null, endDate: string | null): Trip {
  return {
    id: 42,
    tripName: "Test Trip",
    startDate: startDate as string,
    endDate: endDate as string,
    baseCurrency: "LAK",
    status: "APPROVED",
    ownerId: 1,
    ownerName: "Alice",
    totalBudget: 10_000_000,
    totalSpent: 2_000_000,
    exchangeRates: [],
    participants: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeEmptySummary(): TripSummaryShape {
  return {
    tripId: 42,
    tripName: "Test Trip",
    ownerName: "Alice",
    baseCurrency: "LAK",
    totalBudget: 10_000_000,
    totalSpent: 2_000_000,
    balance: 8_000_000,
    balanceType: "BALANCED" as const,
    categories: [],
    days: [],
    totalAdvanceLak: 0,
    remainingAdvanceLak: 0,
    advanceCashRecords: [],
  };
}

function renderSummary(startDate: string | null, endDate: string | null) {
  mockUseGetTripSummary.mockReturnValue({
    data: makeEmptySummary(),
    isLoading: false,
  });
  mockUseGetTrip.mockReturnValue({
    data: makeTrip(startDate, endDate),
    isLoading: false,
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripSummary />
    </QueryClientProvider>,
  );
}

/**
 * Collapses all whitespace in a string to single spaces and trims both ends.
 * Used to normalize multi-text-node content for reliable assertions.
 */
function normalizeWs(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/**
 * Finds the day-count <span> in the rendered output and returns its
 * normalized textContent, or null when no such span is present.
 *
 * The span is identified by the presence of the Lao "ມື้" word (U+0EA1 U+0EB7
 * U+0EC9) in its text content.
 */
function getDaySpanText(container: HTMLElement): string | null {
  const spans = Array.from(container.querySelectorAll("span"));
  const daySpan = spans.find((s) =>
    (s.textContent ?? "").includes(LAO_DAY),
  );
  return daySpan ? normalizeWs(daySpan.textContent ?? "") : null;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — totalDays calculation and ມື้ label", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("renders '6 ມື้' for a Jan 15 – Jan 20 trip (inclusive 6-day span)", () => {
    const { container } = renderSummary("2026-01-15", "2026-01-20");

    const dayText = getDaySpanText(container);
    expect(dayText).not.toBeNull();
    expect(dayText).toContain("6");
    expect(dayText).toContain(LAO_DAY);
  });

  it("renders '1 ມື้' when start and end are the same day (single-day trip)", () => {
    const { container } = renderSummary("2026-03-10", "2026-03-10");

    const dayText = getDaySpanText(container);
    expect(dayText).not.toBeNull();
    expect(dayText).toContain("1");
    expect(dayText).toContain(LAO_DAY);
  });

  it("renders '31 ມື้' for a full-month span (Jan 1 – Jan 31)", () => {
    const { container } = renderSummary("2026-01-01", "2026-01-31");

    const dayText = getDaySpanText(container);
    expect(dayText).not.toBeNull();
    expect(dayText).toContain("31");
    expect(dayText).toContain(LAO_DAY);
  });

  it("renders '7 ມື°' for a cross-month span (Jan 28 – Feb 3)", () => {
    const { container } = renderSummary("2026-01-28", "2026-02-03");

    const dayText = getDaySpanText(container);
    expect(dayText).not.toBeNull();
    expect(dayText).toContain("7");
    expect(dayText).toContain(LAO_DAY);
  });

  it("renders '7 ມື°' for a cross-year span (Dec 28 – Jan 3)", () => {
    const { container } = renderSummary("2025-12-28", "2026-01-03");

    const dayText = getDaySpanText(container);
    expect(dayText).not.toBeNull();
    expect(dayText).toContain("7");
    expect(dayText).toContain(LAO_DAY);
  });

  it("renders the ມື้ label when both startDate and endDate are provided", () => {
    const { container } = renderSummary("2026-01-15", "2026-01-20");

    expect(getDaySpanText(container)).not.toBeNull();
  });

  it("does not render the ມື้ label when startDate is missing", () => {
    const { container } = renderSummary(null, "2026-01-20");

    expect(getDaySpanText(container)).toBeNull();
  });

  it("does not render the ມື้ label when endDate is missing", () => {
    const { container } = renderSummary("2026-01-15", null);

    expect(getDaySpanText(container)).toBeNull();
  });

  it("does not render the ມື้ label when both dates are missing", () => {
    const { container } = renderSummary(null, null);

    expect(getDaySpanText(container)).toBeNull();
  });

  it("totalDays count appears alongside the formatted date range", () => {
    const { container } = renderSummary("2026-01-15", "2026-01-20");

    // Date range is displayed in the same block as the day count
    const bodyText = container.textContent ?? "";
    expect(bodyText).toContain("15/01/2026");
    expect(bodyText).toContain("20/01/2026");
    expect(getDaySpanText(container)).toContain("6");
    expect(getDaySpanText(container)).toContain(LAO_DAY);
  });
});
