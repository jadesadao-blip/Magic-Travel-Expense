/**
 * Component-level date-initialisation tests for ExpenseEntryModal —
 * the sheet used to *create* a new expense.
 *
 * The expense date is intentionally NOT locked to the trip range: staff may
 * record expenses on any date (e.g. early-travel or late-settlement days), for
 * both billed and no-bill expenses. The date input therefore carries no
 * `min`/`max` constraint and the value is never clamped.
 *
 * The initial value is computed as:
 *   toDateInput(new Date())  →  new Date().toISOString().split("T")[0]
 *
 * Using toISOString() (UTC) keeps the default free of the classic off-by-one
 * shift that a naive date-fns format() at a negative UTC offset would produce.
 *
 * Tests run under TZ=America/New_York (UTC-5 EST in January, UTC-4 EDT in
 * summer), configured in the `test` script in package.json.
 *
 * Covered:
 *  - The test environment is UTC-5 in January (makes date-shift assertions meaningful)
 *  - The date input has NO min / max attribute (range lock removed)
 *  - Initial value = today's UTC date, even when local time is the prior day
 *  - A date outside the trip range can be entered and is NOT clamped
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── @tanstack/react-query ───────────────────────────────────────────────── */

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

/* ── @workspace/api-client-react ─────────────────────────────────────────── */

vi.mock("@workspace/api-client-react", () => ({
  useCreateExpense: () => ({ mutate: vi.fn(), isPending: false }),
  useScanReceipt: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRequestUploadUrl: () => ({ mutateAsync: vi.fn() }),
  useGetCurrentUser: () => ({ data: { id: 1, fullName: "Test User", role: "EMPLOYEE" } }),
  getGetTripQueryKey: (id: number) => ["trip", id],
  getGetTripTimelineQueryKey: (id: number) => ["tripTimeline", id],
  getGetTripSummaryQueryKey: (id: number) => ["tripSummary", id],
  useListExchangeLogs: () => ({ data: { logs: [] } }),
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  getGetDashboardQueryKey: () => ["dashboard"],
}));

/* ── UI primitives ───────────────────────────────────────────────────────── */

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({
    children,
  }: {
    children: React.ReactNode;
    className?: string;
    onPointerDownOutside?: () => void;
    onInteractOutside?: () => void;
  }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

vi.mock("@/components/ui/label", () => ({
  Label: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
}));

vi.mock("@/components/ui/textarea", () => ({
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectValue: ({ placeholder }: { placeholder?: string }) => <span>{placeholder}</span>,
  SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/ui/spinner", () => ({
  Spinner: () => <span data-testid="spinner">...</span>,
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

/* ── Subject under test (imported after all mocks) ───────────────────────── */

import type { TripDetail } from "@workspace/api-client-react";

const { default: ExpenseEntryModal } = await import(
  "@/components/ExpenseEntryModal"
);

/* ── Helpers ─────────────────────────────────────────────────────────────── */

/**
 * Minimal TripDetail fixture.  Only the fields that ExpenseEntryModal reads
 * at render-time are populated; everything else is null / empty.
 *
 * Cast via `as unknown as TripDetail` — the same pattern used in
 * src/components/ExpenseEntryModal.test.tsx — so the fixture stays lean
 * without enumerating every optional field in the full schema.
 */
function makeTrip(overrides: Record<string, unknown> = {}): TripDetail {
  return {
    id: 42,
    tripName: "Date Init Trip",
    status: "ACTIVE",
    startDate: "2026-01-15",
    endDate: "2026-01-20",
    destination: null,
    projectCode: null,
    planEdited: false,
    ownerId: 1,
    baseCurrency: "LAK",
    totalBudget: 5_000_000,
    totalSpent: 0,
    noBillLimitLak: null,
    categories: [],
    participants: [],
    exchangeRates: [],
    myRole: "OWNER",
    ...overrides,
  } as unknown as TripDetail;
}

/* ── Tests ────────────────────────────────────────────────────────────────── */

describe("ExpenseEntryModal — date input initialisation (no range lock)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /* ── Environment sanity ─────────────────────────────────────────────────── */

  it("test environment is UTC-5 in January — confirms date-shift assertions are meaningful", () => {
    expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(300);
  });

  /* ── No range lock on the date input ────────────────────────────────────── */

  it("date input has NO min attribute — dates before the trip start are selectable", () => {
    render(<ExpenseEntryModal trip={makeTrip()} open onOpenChange={vi.fn()} />);
    const input = screen.getByTestId("input-date");
    expect(input).not.toHaveAttribute("min");
  });

  it("date input has NO max attribute — dates after the trip end are selectable", () => {
    render(<ExpenseEntryModal trip={makeTrip()} open onOpenChange={vi.fn()} />);
    const input = screen.getByTestId("input-date");
    expect(input).not.toHaveAttribute("max");
  });

  /* ── Initial value = today's UTC date (no off-by-one shift) ──────────────── */

  it("initial expenseDate value = today's UTC date, not the local prior day", () => {
    // UTC midnight Jan 15 = local Jan 14 19:00 EST.
    // toDateInput(new Date()) = "2026-01-15T00:00:00.000Z".split("T")[0] = "2026-01-15".
    // A naive format(new Date(), "yyyy-MM-dd") at UTC-5 would give "2026-01-14".
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T00:00:00.000Z"));

    render(<ExpenseEntryModal trip={makeTrip()} open onOpenChange={vi.fn()} />);
    const input = screen.getByTestId("input-date") as HTMLInputElement;
    expect(input.value).toBe("2026-01-15");
  });

  it("initial value reflects today even when today is outside the trip range", () => {
    // Today (Feb 10) is well after the trip (Jan 15–20). The value must follow
    // today, not be clamped back into the trip range.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-10T12:00:00.000Z"));

    render(<ExpenseEntryModal trip={makeTrip()} open onOpenChange={vi.fn()} />);
    const input = screen.getByTestId("input-date") as HTMLInputElement;
    expect(input.value).toBe("2026-02-10");
  });

  /* ── Out-of-range dates are accepted, not clamped ───────────────────────── */

  it("a date AFTER the trip end can be entered and is not clamped to the end", () => {
    render(<ExpenseEntryModal trip={makeTrip()} open onOpenChange={vi.fn()} />);
    const input = screen.getByTestId("input-date") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2026-03-01" } });
    expect(input.value).toBe("2026-03-01");
  });

  it("a date BEFORE the trip start can be entered and is not clamped to the start", () => {
    render(<ExpenseEntryModal trip={makeTrip()} open onOpenChange={vi.fn()} />);
    const input = screen.getByTestId("input-date") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "2025-12-01" } });
    expect(input.value).toBe("2025-12-01");
  });
});
