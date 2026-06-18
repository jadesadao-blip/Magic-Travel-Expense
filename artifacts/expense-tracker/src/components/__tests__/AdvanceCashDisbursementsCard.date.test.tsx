/**
 * Tests that DisbursementRow renders the givenAt date string correctly
 * when the process timezone is behind UTC (America/New_York, UTC-5).
 *
 * Why this matters:
 *   `new Date("2026-01-15")` treats the date-only string as UTC midnight.
 *   In America/New_York (UTC-5) that resolves to 2026-01-14 19:00 local time,
 *   so `format(date, "dd/MM")` would render "14/01" — one day early.
 *   `parseLocalDate("2026-01-15")` appends "T00:00:00" before parsing, forcing
 *   local midnight, so the rendered date is correctly "15/01".
 *
 * The test suite is run with TZ=America/New_York (see package.json "test"
 * script), so the date-shift scenario is always active.
 *
 * The test WILL FAIL if parseLocalDate is replaced with plain `new Date()`.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { format } from "date-fns";

// ---------------------------------------------------------------------------
// Module mocks — registered before component import so vi.mock() hoisting
// places them at the top of the module graph.
// ---------------------------------------------------------------------------

vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return {
    ...actual,
    Banknote: () => <span data-testid="icon-banknote" />,
    Plus: () => <span />,
    Trash2: () => <span />,
    Loader2: () => <span />,
    TrendingDown: () => <span />,
    TrendingUp: () => <span />,
  };
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

const mockInvalidateQueries = vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

import { useQuery } from "@tanstack/react-query";
import AdvanceCashDisbursementsCard from "../AdvanceCashDisbursementsCard";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRecord(givenAt: string) {
  return {
    id: 1,
    tripId: 10,
    amount: 500000,
    currency: "LAK",
    exchangeRate: 1,
    amountLak: 500000,
    givenById: 1,
    givenByName: "Alice",
    givenAt,
    note: null,
    createdAt: "2026-01-15T00:00:00.000Z",
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("AdvanceCashDisbursementsCard — givenAt date rendering", () => {
  it("renders a YYYY-MM-DD givenAt as the correct dd/MM date in a negative-offset timezone", () => {
    const givenAt = "2026-01-15";

    (useQuery as ReturnType<typeof vi.fn>).mockImplementation(
      ({ queryKey }: { queryKey: unknown[] }) => {
        if (
          Array.isArray(queryKey) &&
          queryKey[0] === "advance-cash-records"
        ) {
          return {
            data: { records: [makeRecord(givenAt)], totalAdvanceLak: 500000 },
            isLoading: false,
          };
        }
        return { data: [], isLoading: false };
      },
    );

    render(
      <AdvanceCashDisbursementsCard
        tripId={10}
        isFinance={false}
        totalSpentLak={0}
        currentUserId={1}
        tripStatus="ACTIVE"
      />,
    );

    expect(screen.getByText("15/01")).toBeInTheDocument();
    expect(screen.queryByText("14/01")).not.toBeInTheDocument();
  });

  it("would render the wrong date if parseLocalDate were replaced with new Date()", () => {
    const givenAt = "2026-01-15";

    const wrongDate = new Date(givenAt);
    const wrongRendered = format(wrongDate, "dd/MM");

    expect(wrongRendered).toBe("14/01");
  });
});
