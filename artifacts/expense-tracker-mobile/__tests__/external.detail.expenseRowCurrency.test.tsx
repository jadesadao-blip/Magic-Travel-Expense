/**
 * Per-row currency display on the External plan detail screen
 * (artifacts/expense-tracker-mobile/app/(home)/external/[id].tsx — ExpenseItem).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * A foreign (non-LAK) expense row must LEAD with the original paid currency +
 * amount (e.g. "USD 50") as the primary figure, with the kip (₭) equivalent
 * ("≈ ₭1,000,000") on a secondary line beneath. A LAK-only row keeps the kip
 * amount as its single figure (fmtLak). There was no lock on this row-level
 * behavior, so a refactor could silently revert to kip-first unnoticed.
 *
 * CONTRACT
 *   - Foreign row primary = fmtForeignAmount(currency, amountPaid) — the amount
 *     actually paid, NOT derived from a display rate.
 *   - Foreign row secondary = "≈ ₭" + rounded amountLak.
 *   - LAK row = single kip figure, no "≈ ₭" secondary line.
 */

let mockExpenses: Array<Record<string, unknown>> = [];

const mockTripData = {
  trip: {
    id: 7,
    tripName: "Bangkok Plan",
    destination: "Bangkok",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    baseCurrency: "LAK",
    exchangeRates: [{ currency: "USD", rate: 20_000 }],
    totalCash: 10_000_000,
    permission: "OWNER",
    isOwner: true,
  },
  activities: [],
  get expenses() {
    return mockExpenses;
  },
  summary: {
    plannedTotal: 0,
    actualTotal: 0,
    byActivity: [],
    byCategory: [],
    currencyTotals: [],
  },
};

jest.mock("@workspace/api-client-react", () => ({
  useCreateExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useDeleteExternalExchange: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  ApiError: class MockApiError extends Error {},
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
  useGetExternalTrip: () => ({
    data: mockTripData,
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
  useCreateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useUpdateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useRemapExternalCurrency: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn().mockResolvedValue(undefined) }),
}));

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "7" }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
  showConfirm: (_t: string, _m: string | undefined, onConfirm: () => void) => onConfirm(),
  showMenu: jest.fn(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: () => null,
}));

jest.mock("@/components/ExternalShareSheet", () => ({
  ExternalShareSheet: () => null,
}));

jest.mock("@/utils/date", () => ({
  parseLocalDate: (v: string) => new Date(`${v}T00:00:00`),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    card: "#fff",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    mutedForeground: "#9ca3af",
    destructive: "#ef4444",
    input: "#f9fafb",
    radius: 8,
    radiusCard: 12,
    radiusInput: 6,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import ExternalTripDetail from "../app/(home)/external/[id]";

function renderDetail(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripDetail />);
  });
  return tree;
}

/** All rendered Text strings, one entry per Text node (joined children). */
function allTexts(tree: ReactTestRenderer): string[] {
  return tree.root.findAllByType(Text).map((n) => {
    const c = n.props.children as unknown;
    return Array.isArray(c) ? c.join("") : String(c ?? "");
  });
}

describe("ExternalTripDetail — per-row paid-currency display", () => {
  beforeEach(() => {
    mockExpenses = [];
  });

  it("shows the paid foreign currency + amount as primary with kip beneath", () => {
    mockExpenses = [
      {
        id: 601,
        tripId: 7,
        category: "ຄ່າທີ່ພັກ",
        expenseDate: "2026-04-01",
        dayNumber: 1,
        timeSlot: "night",
        amountPaid: 50,
        currency: "USD",
        amountLak: 1_000_000,
        remark: "One night",
        activityName: null,
        attachments: [],
      },
    ];
    const tree = renderDetail();
    const texts = allTexts(tree);

    // Primary figure = paid currency + amount (exact standalone Text node).
    expect(texts).toContain("USD 50");
    // Secondary figure = kip equivalent of stored amountLak.
    expect(texts).toContain("≈ ₭1,000,000");
    // The row must NOT lead with a plain kip figure for a foreign expense.
    expect(texts).not.toContain("₭1,000,000");
  });

  it("shows only the kip amount for a LAK-only row (no ≈ ₭ secondary line)", () => {
    mockExpenses = [
      {
        id: 602,
        tripId: 7,
        category: "ຄ່າແທັກຊີ",
        expenseDate: "2026-04-01",
        dayNumber: 1,
        timeSlot: "morning",
        amountPaid: 250_000,
        currency: "LAK",
        amountLak: 250_000,
        remark: "Airport transfer",
        activityName: null,
        attachments: [],
      },
    ];
    const tree = renderDetail();
    const texts = allTexts(tree);

    // Single kip figure, no currency code, no "≈" secondary line for this row.
    expect(texts).toContain("₭250,000");
    expect(texts.some((s) => s.includes("LAK 250"))).toBe(false);
    expect(texts.some((s) => s.includes("≈ ₭250,000"))).toBe(false);
  });
});
