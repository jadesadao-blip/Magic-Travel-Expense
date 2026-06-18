/**
 * Component-level tests for advance-cash givenAt date rendering in TripSummary
 * (trips/summary.tsx).
 *
 * These tests guard against the YYYY-MM-DD timezone bug: a date-only string
 * like "2026-01-15" parsed with plain `new Date(d)` is treated as UTC midnight.
 * In a UTC− timezone (e.g. UTC-5 — America/New_York EST) that is already the
 * previous local day, so the rendered date would show "14/01/2026" instead of
 * "15/01/2026".
 *
 * The component uses parseLocalDate() which appends "T00:00:00" to date-only
 * strings before constructing a Date, forcing local-midnight semantics and the
 * correct calendar date regardless of the host timezone.
 *
 * These tests run under TZ=America/New_York (UTC-5 / EST) — set via the `test`
 * script in package.json as `TZ=America/New_York vitest run`.
 *
 * What is covered:
 *  - A givenAt "2026-01-15" renders as "15/01/2026", not "14/01/2026" (UTC-5 regression)
 *  - A givenAt "2026-06-18" renders as "18/06/2026", not "17/06/2026" (UTC-5 regression)
 *  - An end-of-month givenAt "2026-01-31" renders as "31/01/2026", not "30/01/2026"
 *  - A year-boundary givenAt "2026-01-01" renders as "01/01/2026", not "31/12/2025"
 *  - Multiple records each render their own correct dates independently
 *  - The test would fail if new Date(dateString) were used instead of parseLocalDate
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TripSummary as TripSummaryShape } from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// Spy functions defined before vi.mock() so the factory closure captures them.
// ---------------------------------------------------------------------------

const mockUseGetTripSummary = vi.fn();

// ---------------------------------------------------------------------------
// Module mocks — registered before component import so vi.mock hoisting works.
// ---------------------------------------------------------------------------

vi.mock("wouter", () => ({
  useRoute: () => [true, { id: "42" }],
  useLocation: () => ["/trips/42/summary", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  useGetTripSummary: (...args: unknown[]) => mockUseGetTripSummary(...args),
  useGetTrip: () => ({ data: undefined }),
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

function makeRecord(
  id: number,
  givenAt: string,
  overrides: Partial<{
    givenByName: string | null;
    note: string | null;
    amount: number;
    currency: string;
    amountLak: number;
  }> = {},
) {
  return {
    id,
    tripId: 42,
    givenAt,
    givenByName: overrides.givenByName ?? "Test User",
    note: overrides.note ?? null,
    amount: overrides.amount ?? 1_000_000,
    currency: overrides.currency ?? "LAK",
    exchangeRate: 1,
    amountLak: overrides.amountLak ?? 1_000_000,
    givenById: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeSummary(records: ReturnType<typeof makeRecord>[]): TripSummaryShape {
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
    totalAdvanceLak: 3_000_000,
    remainingAdvanceLak: 1_000_000,
    advanceCashRecords: records,
  };
}

function renderSummary(summary: TripSummaryShape) {
  mockUseGetTripSummary.mockReturnValue({ data: summary, isLoading: false });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TripSummary />
    </QueryClientProvider>,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — advance-cash givenAt date rendering (YYYY-MM-DD must show the correct calendar date)", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
  });

  it("test environment is UTC-5 — confirms timezone-sensitive assertions are valid", () => {
    // getTimezoneOffset() returns minutes WEST of UTC.
    // UTC-5 / EST (January, no DST) → +300 minutes.
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  it("naive new Date('YYYY-MM-DD') shifts the date backward in UTC-5 (demonstrates the bug)", () => {
    // UTC midnight Jan 15 = Jan 14 at 19:00 local (UTC-5).
    expect(new Date("2026-01-15").getDate()).toBe(14);
  });

  it("renders givenAt '2026-01-15' as '15/01/2026', not '14/01/2026'", () => {
    renderSummary(makeSummary([makeRecord(1, "2026-01-15")]));

    expect(screen.getByText("15/01/2026")).toBeInTheDocument();
    expect(screen.queryByText("14/01/2026")).not.toBeInTheDocument();
  });

  it("renders givenAt '2026-06-18' as '18/06/2026', not '17/06/2026'", () => {
    renderSummary(makeSummary([makeRecord(1, "2026-06-18")]));

    expect(screen.getByText("18/06/2026")).toBeInTheDocument();
    expect(screen.queryByText("17/06/2026")).not.toBeInTheDocument();
  });

  it("renders end-of-month givenAt '2026-01-31' as '31/01/2026', not '30/01/2026'", () => {
    renderSummary(makeSummary([makeRecord(1, "2026-01-31")]));

    expect(screen.getByText("31/01/2026")).toBeInTheDocument();
    expect(screen.queryByText("30/01/2026")).not.toBeInTheDocument();
  });

  it("renders year-boundary givenAt '2026-01-01' as '01/01/2026', not '31/12/2025'", () => {
    renderSummary(makeSummary([makeRecord(1, "2026-01-01")]));

    expect(screen.getByText("01/01/2026")).toBeInTheDocument();
    expect(screen.queryByText("31/12/2025")).not.toBeInTheDocument();
  });

  it("renders correct dates for multiple records independently", () => {
    renderSummary(
      makeSummary([
        makeRecord(1, "2026-01-15", { givenByName: "Alice" }),
        makeRecord(2, "2026-06-30", { givenByName: "Bob" }),
      ]),
    );

    expect(screen.getByText("15/01/2026")).toBeInTheDocument();
    expect(screen.getByText("30/06/2026")).toBeInTheDocument();
    expect(screen.queryByText("14/01/2026")).not.toBeInTheDocument();
    expect(screen.queryByText("29/06/2026")).not.toBeInTheDocument();
  });

  it("renders December 31 givenAt '2025-12-31' as '31/12/2025', not '30/12/2025'", () => {
    renderSummary(makeSummary([makeRecord(1, "2025-12-31")]));

    expect(screen.getByText("31/12/2025")).toBeInTheDocument();
    expect(screen.queryByText("30/12/2025")).not.toBeInTheDocument();
  });
});
