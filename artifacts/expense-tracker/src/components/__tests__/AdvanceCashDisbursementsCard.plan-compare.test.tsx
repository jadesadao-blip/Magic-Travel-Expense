/**
 * Tests for the planned-vs-actual advance comparison row in
 * AdvanceCashDisbursementsCard.
 *
 * The row compares plannedAdvanceUsd (budget plan) against the actual USD
 * disbursed (sum of records with currency === "USD"):
 *   - actual === planned → ✅ ຕົງກັນ        (green)
 *   - actual <  planned → ⚠️ ຈ່າຍໜ້ອຍກວ່າແຜນ $X (yellow/amber)
 *   - actual >  planned → 🔴 ຈ່າຍເກີນແຜນ $X    (red)
 * The row is hidden entirely when plannedAdvanceUsd is 0 / not provided.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return {
    ...actual,
    Banknote: () => <span />,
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

vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

import { useQuery } from "@tanstack/react-query";
import AdvanceCashDisbursementsCard from "../AdvanceCashDisbursementsCard";

function usdRecord(id: number, amount: number) {
  return {
    id,
    tripId: 10,
    amount,
    currency: "USD",
    exchangeRate: 21000,
    amountLak: amount * 21000,
    givenById: 1,
    givenByName: "Alice",
    givenAt: "2026-01-15",
    note: null,
    createdAt: "2026-01-15T00:00:00.000Z",
  };
}

function mockRecords(
  records: ReturnType<typeof usdRecord>[],
  totalAdvanceLak: number,
) {
  (useQuery as ReturnType<typeof vi.fn>).mockImplementation(
    ({ queryKey }: { queryKey: unknown[] }) => {
      if (Array.isArray(queryKey) && queryKey[0] === "advance-cash-records") {
        return { data: { records, totalAdvanceLak }, isLoading: false };
      }
      return { data: [], isLoading: false };
    },
  );
}

function renderCard(plannedAdvanceUsd?: number) {
  return render(
    <AdvanceCashDisbursementsCard
      tripId={10}
      isFinance={false}
      totalSpentLak={0}
      currentUserId={1}
      tripStatus="ACTIVE"
      plannedAdvanceUsd={plannedAdvanceUsd}
    />,
  );
}

describe("AdvanceCashDisbursementsCard — planned vs actual row", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hides the comparison row when plannedAdvanceUsd is 0 / omitted", () => {
    mockRecords([usdRecord(1, 500)], 500 * 21000);
    renderCard(0);
    expect(screen.queryByTestId("advance-plan-compare")).toBeNull();
  });

  it("shows ✅ ຕົງກັນ when actual equals planned", () => {
    mockRecords([usdRecord(1, 300), usdRecord(2, 200)], 500 * 21000);
    renderCard(500);

    expect(screen.getByTestId("advance-plan-compare")).toBeInTheDocument();
    expect(screen.getByTestId("advance-planned-usd")).toHaveTextContent("$500.00 USD");
    expect(screen.getByTestId("advance-actual-usd")).toHaveTextContent("$500.00 USD");

    const status = screen.getByTestId("advance-plan-status");
    expect(status).toHaveTextContent("✅ ຕົງກັນ");
    expect(status.className).toContain("text-emerald-500");
  });

  it("shows ⚠️ with the shortfall when actual is less than planned", () => {
    mockRecords([usdRecord(1, 300)], 300 * 21000);
    renderCard(500);

    expect(screen.getByTestId("advance-actual-usd")).toHaveTextContent("$300.00 USD");
    const status = screen.getByTestId("advance-plan-status");
    expect(status).toHaveTextContent("⚠️ ຈ່າຍໜ້ອຍກວ່າແຜນ $200.00");
    expect(status.className).toContain("text-amber-500");
  });

  it("shows 🔴 with the overage when actual exceeds planned", () => {
    mockRecords([usdRecord(1, 650)], 650 * 21000);
    renderCard(500);

    expect(screen.getByTestId("advance-actual-usd")).toHaveTextContent("$650.00 USD");
    const status = screen.getByTestId("advance-plan-status");
    expect(status).toHaveTextContent("🔴 ຈ່າຍເກີນແຜນ $150.00");
    expect(status.className).toContain("text-red-500");
  });

  it("includes non-USD disbursements converted to USD when summing the actual total", () => {
    // A LAK disbursement of 2,100,000₭ converts to $100 at the USD record's
    // rate (21,000), so the actual total = $500 (USD) + $100 (LAK) = $600,
    // i.e. $100 over the $500 plan.
    const lakRecord = {
      ...usdRecord(2, 0),
      id: 2,
      amount: 2_100_000,
      currency: "LAK",
      exchangeRate: 1,
      amountLak: 2_100_000,
    };
    mockRecords([usdRecord(1, 500), lakRecord], 500 * 21000 + 2_100_000);
    renderCard(500);

    expect(screen.getByTestId("advance-actual-usd")).toHaveTextContent("$600.00 USD");
    expect(screen.getByTestId("advance-plan-status")).toHaveTextContent("🔴 ຈ່າຍເກີນແຜນ $100.00");
  });
});
