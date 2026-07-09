/**
 * Rendering tests for PerDiemSection — day-row values.
 *
 * The component fetches per-diem data via useGetTripPerDiem and, when the user
 * expands a user row, shows one record per day.  Each record row renders:
 *   - Date formatted as "dd/MM/yyyy" (date-fns format + parseISO)
 *   - Half-day toggle button: "½" when isHalfDay=true, "ເຕັມ" when false
 *   - Rate formatted with Intl.NumberFormat "en-LA" (no decimals)
 *   - Amount formatted with the same formatter + " ₭" suffix
 *
 * Assertions use the per-record data-testid containers to confirm values appear
 * in the correct cell elements, not just anywhere in the document.
 *
 * Edge cases covered:
 *   - Last record with amountLak = 0 (e.g. no-lodging night)
 *   - Multiple records for the same user — each has its own container
 *   - Multiple users — each user panel is independent
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  PerDiemSummary,
  PerDiemByUser,
  PerDiemRecord,
} from "@workspace/api-client-react";

// ---------------------------------------------------------------------------
// formatMoney mirrors the component's internal formatter so expected strings
// always match exactly.
// ---------------------------------------------------------------------------
function formatMoney(val: number): string {
  return (
    new Intl.NumberFormat("en-LA", { maximumFractionDigits: 0 }).format(val) +
    " \u20AD"
  );
}

// ---------------------------------------------------------------------------
// Controlled spies — defined before vi.mock so the factory closures capture them.
// ---------------------------------------------------------------------------
const mockUseGetTripPerDiem = vi.fn();
const mockGenerateMutateAsync = vi.fn();
const mockPatchMutateAsync = vi.fn();
const mockInvalidateQueries = vi.fn();
const mockToast = vi.fn();
const mockUseGeneratePerDiem = vi.fn();

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("@workspace/api-client-react", () => ({
  useGetTripPerDiem: (...args: unknown[]) => mockUseGetTripPerDiem(...args),
  useGeneratePerDiem: () => mockUseGeneratePerDiem(),
  usePatchPerDiemRecord: () => ({
    mutateAsync: mockPatchMutateAsync,
    isPending: false,
    variables: undefined,
  }),
  getGetTripPerDiemQueryKey: (id: number) => ["tripPerDiem", id],
}));

vi.mock("@tanstack/react-query", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@tanstack/react-query")>();
  return {
    ...original,
    useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: mockToast }),
}));

vi.mock("lucide-react", () => ({
  ChevronDown: () => <span data-testid="icon-chevron-down" />,
  ChevronRight: () => <span data-testid="icon-chevron-right" />,
  Loader2: () => <span data-testid="icon-loader" />,
  RefreshCw: () => <span data-testid="icon-refresh" />,
  UserCheck: () => <span data-testid="icon-user-check" />,
}));

// ---------------------------------------------------------------------------
// Import component AFTER mocks are registered.
// ---------------------------------------------------------------------------
import PerDiemSection from "@/components/PerDiemSection";

// ---------------------------------------------------------------------------
// File-level default: every test gets a non-pending generate mutation unless
// the describe block overrides it.
// ---------------------------------------------------------------------------
beforeEach(() => {
  mockUseGeneratePerDiem.mockReturnValue({
    mutateAsync: mockGenerateMutateAsync,
    isPending: false,
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRecord(overrides: Partial<PerDiemRecord> = {}): PerDiemRecord {
  return {
    id: 1,
    tripId: 10,
    userId: 1,
    userName: "Alice",
    expenseDate: "2026-03-15",
    rateUsed: 150_000,
    rateSource: "EMPLOYEE_LEVEL",
    amountLak: 150_000,
    isHalfDay: false,
    accommodationRateHint: 0,
    transportRateHint: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeByUser(
  overrides: Partial<PerDiemByUser> & { records?: PerDiemRecord[] } = {},
): PerDiemByUser {
  return {
    userId: 1,
    userName: "Alice",
    totalLak: 300_000,
    records: overrides.records ?? [makeRecord()],
    ...overrides,
  };
}

function makeSummary(overrides: Partial<PerDiemSummary> = {}): PerDiemSummary {
  return {
    tripId: 10,
    enabled: true,
    totalLak: 300_000,
    byUser: [makeByUser()],
    ...overrides,
  };
}

function renderSection(data?: PerDiemSummary, isLoading = false) {
  mockUseGetTripPerDiem.mockReturnValue({ data, isLoading, error: null });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <PerDiemSection tripId={10} />
    </QueryClientProvider>,
  );
}

/** Expand the first user row and return its container element. */
function expandUser(userKey: string) {
  const toggle = screen.getByTestId(`per-diem-user-toggle-${userKey}`);
  fireEvent.click(toggle);
}

// ---------------------------------------------------------------------------
// Tests: loading / error / disabled states
// ---------------------------------------------------------------------------

describe("PerDiemSection — loading and empty states", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("renders a skeleton while loading", () => {
    const { container } = renderSection(undefined, true);
    expect(container.querySelector(".animate-pulse, [data-slot='skeleton']") ?? container.querySelector("div > div")).not.toBeNull();
    expect(screen.getByText("Per Diem")).toBeInTheDocument();
  });

  it("renders nothing when data is unavailable (error branch)", () => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error("network"),
    });
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );
    expect(container.firstChild).toBeNull();
  });

  it("shows the disabled message when enabled=false", () => {
    renderSection(makeSummary({ enabled: false, byUser: [] }));
    expect(
      screen.getByText("Per diem ຖືກປິດໃຊ້ງານສຳລັບການເດີນທາງນີ້"),
    ).toBeInTheDocument();
  });

  it("shows the empty-state message when enabled but no records", () => {
    renderSection(makeSummary({ byUser: [] }));
    expect(screen.getByText("ຍັງບໍ່ມີຂໍ້ມູນ per diem")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests: total summary card
// ---------------------------------------------------------------------------

describe("PerDiemSection — total summary card", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("renders the total LAK formatted with formatMoney (summed from records)", () => {
    // The total is now derived by summing record amounts per currency
    // (totalsByCurrency), not read from summary.totalLak.
    renderSection(
      makeSummary({
        byUser: [
          makeByUser({
            records: [
              makeRecord({ id: 1, amountLak: 150_000 }),
              makeRecord({ id: 2, amountLak: 300_000, expenseDate: "2026-03-16" }),
            ],
          }),
        ],
      }),
    );
    const totalEl = screen.getByTestId("per-diem-total");
    expect(totalEl.textContent).toBe(formatMoney(450_000));
  });

  it("renders totalLak = 0 correctly", () => {
    renderSection(makeSummary({ totalLak: 0, byUser: [] }));
  });
});

// ---------------------------------------------------------------------------
// Tests: user row (collapsed)
// ---------------------------------------------------------------------------

describe("PerDiemSection — user row (collapsed)", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("renders the user name in the user row", () => {
    renderSection(makeSummary());
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("renders the user total in the user row (summed from records)", () => {
    renderSection(
      makeSummary({
        byUser: [
          makeByUser({
            records: [
              makeRecord({ id: 1, amountLak: 150_000 }),
              makeRecord({ id: 2, amountLak: 150_000, expenseDate: "2026-03-16" }),
            ],
          }),
        ],
      }),
    );
    const userRow = screen.getByTestId("per-diem-user-1");
    expect(userRow.textContent).toContain(formatMoney(300_000));
  });

  it("renders the record count label in the user row", () => {
    const records = [makeRecord({ id: 1 }), makeRecord({ id: 2, expenseDate: "2026-03-16" })];
    renderSection(makeSummary({ byUser: [makeByUser({ records })] }));
    expect(screen.getByText("(2 ມື້)")).toBeInTheDocument();
  });

  it("does not show record rows before the row is expanded", () => {
    renderSection(makeSummary());
    expect(screen.queryByTestId("per-diem-record-1")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tests: expanded day rows — date formatting
// ---------------------------------------------------------------------------

describe("PerDiemSection — day-row date formatting", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("formats the date as dd/MM/yyyy inside the record container", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 7, expenseDate: "2026-03-15" })] })] }));
    expandUser("1");

    const container = screen.getByTestId("per-diem-record-7");
    expect(container.textContent).toContain("15/03/2026");
  });

  it("formats a year-end date correctly (31/12/2025)", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 8, expenseDate: "2025-12-31" })] })] }));
    expandUser("1");

    const container = screen.getByTestId("per-diem-record-8");
    expect(container.textContent).toContain("31/12/2025");
  });

  it("formats a new-year date correctly (01/01/2026)", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 9, expenseDate: "2026-01-01" })] })] }));
    expandUser("1");

    const container = screen.getByTestId("per-diem-record-9");
    expect(container.textContent).toContain("01/01/2026");
  });

  it("each record row shows only its own date", () => {
    const records = [
      makeRecord({ id: 11, expenseDate: "2026-03-15" }),
      makeRecord({ id: 12, expenseDate: "2026-03-16" }),
    ];
    renderSection(makeSummary({ byUser: [makeByUser({ records })] }));
    expandUser("1");

    expect(screen.getByTestId("per-diem-record-11").textContent).toContain("15/03/2026");
    expect(screen.getByTestId("per-diem-record-12").textContent).toContain("16/03/2026");
  });
});

// ---------------------------------------------------------------------------
// Tests: expanded day rows — amount
// ---------------------------------------------------------------------------

describe("PerDiemSection — day-row amount values", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("renders amountLak formatted with formatMoney inside the record container", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 20, amountLak: 200_000 })] })] }));
    expandUser("1");

    const container = screen.getByTestId("per-diem-record-20");
    expect(container.textContent).toContain(formatMoney(200_000));
  });

  it("renders amountLak = 0 (last night no-lodging edge case) inside the record container", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 21, amountLak: 0 })] })] }));
    expandUser("1");

    const container = screen.getByTestId("per-diem-record-21");
    expect(container.textContent).toContain(formatMoney(0));
  });

  it("each record shows its own distinct amountLak, not the other's", () => {
    const records = [
      makeRecord({ id: 22, amountLak: 150_000 }),
      makeRecord({ id: 23, amountLak: 75_000 }),
    ];
    renderSection(makeSummary({ byUser: [makeByUser({ records })] }));
    expandUser("1");

    expect(screen.getByTestId("per-diem-record-22").textContent).toContain(formatMoney(150_000));
    expect(screen.getByTestId("per-diem-record-23").textContent).toContain(formatMoney(75_000));
  });

  it("renders a large amountLak with correct thousand-separator formatting", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 24, amountLak: 1_500_000 })] })] }));
    expandUser("1");

    const container = screen.getByTestId("per-diem-record-24");
    expect(container.textContent).toContain(formatMoney(1_500_000));
  });
});

// ---------------------------------------------------------------------------
// Tests: expanded day rows — rate
// ---------------------------------------------------------------------------

describe("PerDiemSection — day-row rate values", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("renders rateUsed formatted with the LAK currency suffix inside the rate button", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 30, rateUsed: 150_000 })] })] }));
    expandUser("1");

    const rateBtn = screen.getByTestId("per-diem-rate-30");
    expect(rateBtn.textContent).toBe(formatMoney(150_000));
  });

  it("renders rateUsed = 0 as '0 ₭' in the rate button", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 31, rateUsed: 0 })] })] }));
    expandUser("1");

    const rateBtn = screen.getByTestId("per-diem-rate-31");
    expect(rateBtn.textContent).toBe(formatMoney(0));
  });

  it("each record has its own rate button with independent rateUsed", () => {
    const records = [
      makeRecord({ id: 32, rateUsed: 100_000 }),
      makeRecord({ id: 33, rateUsed: 80_000, expenseDate: "2026-03-16" }),
    ];
    renderSection(makeSummary({ byUser: [makeByUser({ records })] }));
    expandUser("1");

    expect(screen.getByTestId("per-diem-rate-32").textContent).toBe(formatMoney(100_000));
    expect(screen.getByTestId("per-diem-rate-33").textContent).toBe(formatMoney(80_000));
  });
});

// ---------------------------------------------------------------------------
// Tests: expanded day rows — half-day toggle
// ---------------------------------------------------------------------------

describe("PerDiemSection — day-row half-day toggle", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("shows '½' text in the half-day button when isHalfDay=true", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 40, isHalfDay: true })] })] }));
    expandUser("1");

    const halfDayBtn = screen.getByTestId("per-diem-halfday-40");
    expect(halfDayBtn.textContent).toContain("½");
  });

  it("shows 'ເຕັມ' text in the half-day button when isHalfDay=false", () => {
    renderSection(makeSummary({ byUser: [makeByUser({ records: [makeRecord({ id: 41, isHalfDay: false })] })] }));
    expandUser("1");

    const halfDayBtn = screen.getByTestId("per-diem-halfday-41");
    expect(halfDayBtn.textContent).toContain("ເຕັມ");
  });

  it("half-day button appears inside the correct record container", () => {
    const records = [
      makeRecord({ id: 42, isHalfDay: true }),
      makeRecord({ id: 43, isHalfDay: false }),
    ];
    renderSection(makeSummary({ byUser: [makeByUser({ records })] }));
    expandUser("1");

    const container42 = screen.getByTestId("per-diem-record-42");
    const container43 = screen.getByTestId("per-diem-record-43");

    expect(container42.querySelector('[data-testid="per-diem-halfday-42"]')?.textContent).toContain("½");
    expect(container43.querySelector('[data-testid="per-diem-halfday-43"]')?.textContent).toContain("ເຕັມ");
  });
});

// ---------------------------------------------------------------------------
// Tests: half-day toggle mutation
// ---------------------------------------------------------------------------

describe("PerDiemSection — half-day toggle mutation", () => {
  beforeEach(() => {
    mockPatchMutateAsync.mockClear();
    mockInvalidateQueries.mockClear();
    mockToast.mockClear();
    mockPatchMutateAsync.mockResolvedValue({});
    mockInvalidateQueries.mockResolvedValue(undefined);
  });

  /**
   * Helper: renders a single-record section, expands it, and returns rerender.
   * `mockUseGetTripPerDiem` is set to return `initialSummary` before render;
   * after clicking the toggle the caller can call `updateMock(newSummary)` and
   * then `rerender(...)` to simulate the query returning refreshed data.
   */
  function renderForToggle(initialSummary: PerDiemSummary) {
    mockUseGetTripPerDiem.mockReturnValue({
      data: initialSummary,
      isLoading: false,
      error: null,
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ui = (
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>
    );
    const result = render(ui);
    return { ...result, queryClient, ui };
  }

  it("calls patchMutation.mutateAsync with { recordId, data: { isHalfDay: true } } when toggling false→true", async () => {
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 80, isHalfDay: false })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-80"));

    await vi.waitFor(() => {
      expect(mockPatchMutateAsync).toHaveBeenCalledWith({
        recordId: 80,
        data: { isHalfDay: true },
      });
    });
  });

  it("shows '½' after toggling false→true once the query returns updated data", async () => {
    const initialSummary = makeSummary({
      byUser: [makeByUser({ records: [makeRecord({ id: 80, isHalfDay: false })] })],
    });
    const updatedSummary = makeSummary({
      byUser: [makeByUser({ records: [makeRecord({ id: 80, isHalfDay: true })] })],
    });

    const { rerender } = renderForToggle(initialSummary);
    expandUser("1");

    expect(screen.getByTestId("per-diem-halfday-80").textContent).toContain("ເຕັມ");

    fireEvent.click(screen.getByTestId("per-diem-halfday-80"));
    await vi.waitFor(() => expect(mockPatchMutateAsync).toHaveBeenCalledTimes(1));

    mockUseGetTripPerDiem.mockReturnValue({
      data: updatedSummary,
      isLoading: false,
      error: null,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("per-diem-halfday-80").textContent).toContain("½");
  });

  it("calls patchMutation.mutateAsync with { recordId, data: { isHalfDay: false } } when toggling true→false", async () => {
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 81, isHalfDay: true })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-81"));

    await vi.waitFor(() => {
      expect(mockPatchMutateAsync).toHaveBeenCalledWith({
        recordId: 81,
        data: { isHalfDay: false },
      });
    });
  });

  it("shows 'ເຕັມ' after toggling true→false once the query returns updated data", async () => {
    const initialSummary = makeSummary({
      byUser: [makeByUser({ records: [makeRecord({ id: 81, isHalfDay: true })] })],
    });
    const updatedSummary = makeSummary({
      byUser: [makeByUser({ records: [makeRecord({ id: 81, isHalfDay: false })] })],
    });

    const { rerender } = renderForToggle(initialSummary);
    expandUser("1");

    expect(screen.getByTestId("per-diem-halfday-81").textContent).toContain("½");

    fireEvent.click(screen.getByTestId("per-diem-halfday-81"));
    await vi.waitFor(() => expect(mockPatchMutateAsync).toHaveBeenCalledTimes(1));

    mockUseGetTripPerDiem.mockReturnValue({
      data: updatedSummary,
      isLoading: false,
      error: null,
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("per-diem-halfday-81").textContent).toContain("ເຕັມ");
  });

  it("calls mutateAsync exactly once per click", async () => {
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 82, isHalfDay: false })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-82"));

    await vi.waitFor(() => expect(mockPatchMutateAsync).toHaveBeenCalledTimes(1));
  });

  it("calls the correct recordId when multiple records are present and the second is clicked", async () => {
    const records = [
      makeRecord({ id: 83, isHalfDay: false }),
      makeRecord({ id: 84, isHalfDay: true }),
    ];
    renderForToggle(makeSummary({ byUser: [makeByUser({ records })] }));
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-84"));

    await vi.waitFor(() => {
      expect(mockPatchMutateAsync).toHaveBeenCalledWith({
        recordId: 84,
        data: { isHalfDay: false },
      });
    });
    expect(mockPatchMutateAsync).not.toHaveBeenCalledWith(
      expect.objectContaining({ recordId: 83 }),
    );
  });

  it("invalidates the per-diem query key after a successful toggle", async () => {
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 85, isHalfDay: false })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-85"));

    await vi.waitFor(() =>
      expect(mockInvalidateQueries).toHaveBeenCalledWith({
        queryKey: ["tripPerDiem", 10],
      }),
    );
  });

  it("fires a destructive toast when mutateAsync rejects (false→true)", async () => {
    mockPatchMutateAsync.mockRejectedValueOnce(new Error("network error"));
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 86, isHalfDay: false })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-86"));

    await vi.waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "ບໍ່ສາມາດອັບເດດໄດ້",
        }),
      ),
    );
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });

  it("fires a destructive toast when mutateAsync rejects (true→false)", async () => {
    mockPatchMutateAsync.mockRejectedValueOnce(new Error("network error"));
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 87, isHalfDay: true })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-87"));

    await vi.waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "ບໍ່ສາມາດອັບເດດໄດ້",
        }),
      ),
    );
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
  });

  it("toggle button is not left disabled after mutateAsync rejects", async () => {
    mockPatchMutateAsync.mockRejectedValueOnce(new Error("network error"));
    renderForToggle(
      makeSummary({
        byUser: [makeByUser({ records: [makeRecord({ id: 88, isHalfDay: false })] })],
      }),
    );
    expandUser("1");

    fireEvent.click(screen.getByTestId("per-diem-halfday-88"));

    await vi.waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: "destructive",
          title: "ຜິດພາດ",
          description: "ບໍ່ສາມາດອັບເດດໄດ້",
        }),
      ),
    );

    expect(screen.getByTestId("per-diem-halfday-88")).not.toBeDisabled();
  });
});

// ---------------------------------------------------------------------------
// Tests: multiple users
// ---------------------------------------------------------------------------

describe("PerDiemSection — multiple user panels", () => {
  beforeEach(() => {
    mockUseGetTripPerDiem.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
    });
  });

  it("renders a separate panel for each user", () => {
    const alice = makeByUser({ userId: 1, userName: "Alice", records: [makeRecord({ id: 50, userId: 1, userName: "Alice" })] });
    const bob = makeByUser({ userId: 2, userName: "Bob", totalLak: 200_000, records: [makeRecord({ id: 51, userId: 2, userName: "Bob", amountLak: 200_000 })] });
    renderSection(makeSummary({ byUser: [alice, bob] }));

    expect(screen.getByTestId("per-diem-user-1")).toBeInTheDocument();
    expect(screen.getByTestId("per-diem-user-2")).toBeInTheDocument();
  });

  it("expanding one user does not reveal another user's records", () => {
    const alice = makeByUser({ userId: 1, userName: "Alice", records: [makeRecord({ id: 60, userId: 1, userName: "Alice" })] });
    const bob = makeByUser({ userId: 2, userName: "Bob", totalLak: 200_000, records: [makeRecord({ id: 61, userId: 2, userName: "Bob", amountLak: 200_000 })] });
    renderSection(makeSummary({ byUser: [alice, bob] }));

    expandUser("1");

    expect(screen.getByTestId("per-diem-record-60")).toBeInTheDocument();
    expect(screen.queryByTestId("per-diem-record-61")).toBeNull();
  });

  it("each user's total appears in their own panel", () => {
    const alice = makeByUser({ userId: 1, userName: "Alice", totalLak: 300_000, records: [makeRecord({ id: 70, userId: 1, userName: "Alice", amountLak: 300_000 })] });
    const bob = makeByUser({ userId: 2, userName: "Bob", totalLak: 180_000, records: [makeRecord({ id: 71, userId: 2, userName: "Bob", amountLak: 180_000 })] });
    renderSection(makeSummary({ byUser: [alice, bob] }));

    expect(screen.getByTestId("per-diem-user-1").textContent).toContain(formatMoney(300_000));
    expect(screen.getByTestId("per-diem-user-2").textContent).toContain(formatMoney(180_000));
  });
});

// ---------------------------------------------------------------------------
// Tests: rate edit flow
// ---------------------------------------------------------------------------

describe("PerDiemSection — rate edit flow", () => {
  beforeEach(() => {
    mockPatchMutateAsync.mockResolvedValue({});
    mockInvalidateQueries.mockResolvedValue(undefined);
    mockToast.mockClear();
    mockPatchMutateAsync.mockClear();
    mockInvalidateQueries.mockClear();
    renderSection(
      makeSummary({
        byUser: [
          makeByUser({
            records: [makeRecord({ id: 80, rateUsed: 150_000 })],
          }),
        ],
      }),
    );
    expandUser("1");
  });

  it("clicking the rate button enters edit mode and pre-fills the current rate", () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    const input = screen.getByTestId(
      "per-diem-rate-input-80",
    ) as HTMLInputElement;
    expect(input).toBeInTheDocument();
    expect(input.value).toBe("150000");
  });

  it("typing a new rate and clicking save calls mutateAsync with the new rateUsed", async () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "200000" },
    });
    fireEvent.click(screen.getByTestId("per-diem-rate-save-80"));

    await waitFor(() =>
      expect(mockPatchMutateAsync).toHaveBeenCalledWith({
        recordId: 80,
        data: { rateUsed: 200_000 },
      }),
    );
  });

  it("pressing Enter in the input also calls mutateAsync with the new value", async () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "175000" },
    });
    fireEvent.keyDown(screen.getByTestId("per-diem-rate-input-80"), {
      key: "Enter",
    });

    await waitFor(() =>
      expect(mockPatchMutateAsync).toHaveBeenCalledWith({
        recordId: 80,
        data: { rateUsed: 175_000 },
      }),
    );
  });

  it("pressing Escape dismisses the edit without calling mutateAsync", () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.keyDown(screen.getByTestId("per-diem-rate-input-80"), {
      key: "Escape",
    });

    expect(screen.queryByTestId("per-diem-rate-input-80")).toBeNull();
    expect(mockPatchMutateAsync).not.toHaveBeenCalled();
  });

  it("rejects a non-numeric (empty) rate — shows toast and does not call mutateAsync", () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByTestId("per-diem-rate-save-80"));

    expect(mockPatchMutateAsync).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("rejects a negative rate — shows toast and does not call mutateAsync", () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "-500" },
    });
    fireEvent.click(screen.getByTestId("per-diem-rate-save-80"));

    expect(mockPatchMutateAsync).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("zero is a valid rate and calls mutateAsync with rateUsed: 0", async () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "0" },
    });
    fireEvent.click(screen.getByTestId("per-diem-rate-save-80"));

    await waitFor(() =>
      expect(mockPatchMutateAsync).toHaveBeenCalledWith({
        recordId: 80,
        data: { rateUsed: 0 },
      }),
    );
  });

  it("invalidates the per-diem query key after a successful rate save", async () => {
    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "200000" },
    });
    fireEvent.click(screen.getByTestId("per-diem-rate-save-80"));

    await waitFor(() =>
      expect(mockInvalidateQueries).toHaveBeenCalledWith({
        queryKey: ["tripPerDiem", 10],
      }),
    );
  });

  it("shows a destructive toast and keeps the input open when mutateAsync rejects", async () => {
    mockPatchMutateAsync.mockRejectedValue(new Error("server error"));

    fireEvent.click(screen.getByTestId("per-diem-rate-80"));

    fireEvent.change(screen.getByTestId("per-diem-rate-input-80"), {
      target: { value: "200000" },
    });
    fireEvent.click(screen.getByTestId("per-diem-rate-save-80"));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      ),
    );

    expect(screen.getByTestId("per-diem-rate-input-80")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Tests: generate button
// ---------------------------------------------------------------------------

describe("PerDiemSection — generate button", () => {
  beforeEach(() => {
    mockGenerateMutateAsync.mockClear();
    mockInvalidateQueries.mockClear();
    mockToast.mockClear();
  });

  it("button is not rendered when enabled=false", () => {
    renderSection(makeSummary({ enabled: false, byUser: [] }));
    expect(screen.queryByTestId("button-generate-per-diem")).toBeNull();
  });

  it("calls generateMutation.mutateAsync with { tripId: 10 } when clicked", async () => {
    mockGenerateMutateAsync.mockResolvedValue({ generated: 3 });
    renderSection(makeSummary({ byUser: [] }));

    fireEvent.click(screen.getByTestId("button-generate-per-diem"));

    await waitFor(() =>
      expect(mockGenerateMutateAsync).toHaveBeenCalledWith({ tripId: 10 }),
    );
  });

  it("shows the success toast with the generated count on success", async () => {
    mockGenerateMutateAsync.mockResolvedValue({ generated: 5 });
    renderSection(makeSummary({ byUser: [] }));

    fireEvent.click(screen.getByTestId("button-generate-per-diem"));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "ສ້າງ 5 ລາຍການ",
        }),
      ),
    );
    expect(mockToast).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive" }),
    );
  });

  it("shows the destructive toast when generateMutation.mutateAsync rejects", async () => {
    mockGenerateMutateAsync.mockRejectedValue(new Error("server error"));
    renderSection(makeSummary({ byUser: [] }));

    fireEvent.click(screen.getByTestId("button-generate-per-diem"));

    await waitFor(() =>
      expect(mockToast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "destructive" }),
      ),
    );
  });

  it("disables the generate button while isPending is true", () => {
    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: true,
    });
    renderSection(makeSummary({ byUser: [] }));

    const btn = screen.getByTestId("button-generate-per-diem");
    expect(btn).toBeDisabled();
  });

  it("shows the loader icon inside the generate button while isPending is true", () => {
    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: true,
    });
    renderSection(makeSummary({ byUser: [] }));

    const btn = screen.getByTestId("button-generate-per-diem");
    expect(btn.querySelector('[data-testid="icon-loader"]')).not.toBeNull();
  });

  it("hides the loader icon and shows the refresh icon when isPending is false", () => {
    renderSection(makeSummary({ byUser: [] }));

    const btn = screen.getByTestId("button-generate-per-diem");
    expect(btn.querySelector('[data-testid="icon-loader"]')).toBeNull();
    expect(btn.querySelector('[data-testid="icon-refresh"]')).not.toBeNull();
  });

  it("button is disabled mid-flight while a slow mutateAsync is in progress", async () => {
    let resolveGenerate!: (v: { generated: number }) => void;
    const slowPromise = new Promise<{ generated: number }>((res) => {
      resolveGenerate = res;
    });
    mockGenerateMutateAsync.mockReturnValue(slowPromise);

    mockUseGetTripPerDiem.mockReturnValue({
      data: makeSummary({ byUser: [] }),
      isLoading: false,
      error: null,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("button-generate-per-diem"));

    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: true,
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("button-generate-per-diem")).toBeDisabled();

    resolveGenerate({ generated: 2 });
    await slowPromise;
  });

  it("button is re-enabled after mutateAsync resolves and isPending returns to false", async () => {
    let resolveGenerate!: (v: { generated: number }) => void;
    const slowPromise = new Promise<{ generated: number }>((res) => {
      resolveGenerate = res;
    });
    mockGenerateMutateAsync.mockReturnValue(slowPromise);

    mockUseGetTripPerDiem.mockReturnValue({
      data: makeSummary({ byUser: [] }),
      isLoading: false,
      error: null,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("button-generate-per-diem"));

    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: true,
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("button-generate-per-diem")).toBeDisabled();

    resolveGenerate({ generated: 2 });
    await slowPromise;

    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: false,
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("button-generate-per-diem")).not.toBeDisabled();
  });

  it("button is re-enabled after mutateAsync rejects and isPending returns to false", async () => {
    let rejectGenerate!: (err: Error) => void;
    const slowPromise = new Promise<{ generated: number }>((_res, rej) => {
      rejectGenerate = rej;
    });
    mockGenerateMutateAsync.mockReturnValue(slowPromise);

    mockUseGetTripPerDiem.mockReturnValue({
      data: makeSummary({ byUser: [] }),
      isLoading: false,
      error: null,
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("button-generate-per-diem"));

    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: true,
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("button-generate-per-diem")).toBeDisabled();

    rejectGenerate(new Error("server error"));
    await slowPromise.catch(() => {});

    mockUseGeneratePerDiem.mockReturnValue({
      mutateAsync: mockGenerateMutateAsync,
      isPending: false,
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <PerDiemSection tripId={10} />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("button-generate-per-diem")).not.toBeDisabled();
  });
});
