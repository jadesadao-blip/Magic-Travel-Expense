/**
 * Component-level tests for trip startDate / endDate rendering in TripSummary
 * (trips/summary.tsx, line 274).
 *
 * These tests guard against the YYYY-MM-DD timezone bug: a date-only string
 * like "2026-01-15" parsed with plain `new Date(d)` is treated as UTC midnight.
 * In a UTC− timezone (e.g. UTC-5 — America/New_York EST) that is already the
 * previous local day, so the rendered date would show "14/01/2026" instead of
 * "15/01/2026".
 *
 * The component uses parseLocalDate() (lines 134–135 of summary.tsx) which
 * appends "T00:00:00" to date-only strings before constructing a Date, forcing
 * local-midnight semantics and the correct calendar date regardless of the host
 * timezone.
 *
 * These tests run under TZ=America/New_York (UTC-5 / EST) — set via the `test`
 * script in package.json as `TZ=America/New_York vitest run`.
 *
 * What is covered:
 *  - startDate "2026-01-15" renders as "15/01/2026", not "14/01/2026" (UTC-5 regression)
 *  - endDate "2026-01-20" renders as "20/01/2026", not "19/01/2026" (UTC-5 regression)
 *  - A year-boundary startDate "2026-01-01" renders as "01/01/2026", not "31/12/2025"
 *  - A year-boundary endDate "2025-12-31" renders as "31/12/2025", not "30/12/2025"
 *  - Both startDate and endDate render correctly in the same component (combined check)
 *  - A summer (EDT, UTC-4) date pair renders without shifting (UTC-4 regression)
 *  - The test would fail if new Date(dateString) were used instead of parseLocalDate
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  TripSummary as TripSummaryShape,
  Trip,
} from "@workspace/api-client-react";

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

function makeTrip(startDate: string, endDate: string): Trip {
  return {
    id: 42,
    tripName: "Test Trip",
    startDate,
    endDate,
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

function renderSummary(startDate: string, endDate: string) {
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TripSummary — trip startDate / endDate rendering (YYYY-MM-DD must show the correct calendar date)", () => {
  beforeEach(() => {
    mockUseGetTripSummary.mockReturnValue({ data: undefined, isLoading: false });
    mockUseGetTrip.mockReturnValue({ data: undefined, isLoading: false });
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

  it("renders startDate '2026-01-15' as '15/01/2026', not '14/01/2026'", () => {
    renderSummary("2026-01-15", "2026-01-20");

    expect(screen.getByText(/15\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/14\/01\/2026/)).not.toBeInTheDocument();
  });

  it("renders endDate '2026-01-20' as '20/01/2026', not '19/01/2026'", () => {
    renderSummary("2026-01-15", "2026-01-20");

    expect(screen.getByText(/20\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/19\/01\/2026/)).not.toBeInTheDocument();
  });

  it("renders both startDate and endDate correctly in a single component render", () => {
    renderSummary("2026-01-15", "2026-01-20");

    // Both dates appear in the "dd/MM/yyyy – dd/MM/yyyy" range string
    expect(screen.getByText(/15\/01\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/20\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/14\/01\/2026/)).not.toBeInTheDocument();
    expect(screen.queryByText(/19\/01\/2026/)).not.toBeInTheDocument();
  });

  it("renders year-boundary startDate '2026-01-01' as '01/01/2026', not '31/12/2025'", () => {
    renderSummary("2026-01-01", "2026-01-05");

    expect(screen.getByText(/01\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/31\/12\/2025/)).not.toBeInTheDocument();
  });

  it("renders year-boundary endDate '2025-12-31' as '31/12/2025', not '30/12/2025'", () => {
    renderSummary("2025-12-28", "2025-12-31");

    expect(screen.getByText(/31\/12\/2025/)).toBeInTheDocument();
    expect(screen.queryByText(/30\/12\/2025/)).not.toBeInTheDocument();
  });

  it("does not shift a summer date pair backward under America/New_York EDT (UTC-4)", () => {
    // naive new Date("2026-06-18") under UTC-4 → Jun 17 → "17/06/2026"
    // parseLocalDate("2026-06-18") → Jun 18 → "18/06/2026" — CORRECT
    renderSummary("2026-06-18", "2026-06-25");

    expect(screen.getByText(/18\/06\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/25\/06\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/17\/06\/2026/)).not.toBeInTheDocument();
    expect(screen.queryByText(/24\/06\/2026/)).not.toBeInTheDocument();
  });

  it("renders end-of-month endDate '2026-01-31' as '31/01/2026', not '30/01/2026'", () => {
    renderSummary("2026-01-28", "2026-01-31");

    expect(screen.getByText(/31\/01\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/30\/01\/2026/)).not.toBeInTheDocument();
  });
});
