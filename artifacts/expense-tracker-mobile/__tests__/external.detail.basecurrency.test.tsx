/**
 * Foreign budget-currency display on the External plan detail screen
 * (artifacts/expense-tracker-mobile/app/(home)/external/[id].tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * When an External user plans a trip in a non-LAK currency, the mobile detail
 * must show amounts in the SELECTED currency first, with the kip (₭) equivalent
 * below — not kip only. Amounts are stored in LAK, so the screen divides by the
 * base-currency rate for display. Covers header totals and total cash.
 */

let mockTripBaseCurrency = "USD";
let mockExpenses: Array<Record<string, unknown>> = [];

const mockTripData = {
  trip: {
    id: 7,
    tripName: "Bangkok Plan",
    destination: "Bangkok",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    get baseCurrency() {
      return mockTripBaseCurrency;
    },
    exchangeRates: [{ currency: "USD", rate: 16_500 }],
    totalCash: 33_000_000,
    permission: "OWNER",
    isOwner: true,
  },
  activities: [
    { id: 101, tripId: 7, name: "Hotel", plannedAmount: 49_500_000, actualLak: 0 },
  ],
  get expenses() {
    return mockExpenses;
  },
  summary: {
    plannedTotal: 52_800_000,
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

function textOf(tree: ReactTestRenderer, testID: string): string {
  return tree.root
    .findByProps({ testID })
    .findAllByType(Text)
    .map((n) => n.props.children as unknown)
    .concat([tree.root.findByProps({ testID }).props.children as unknown])
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join(" ");
}

describe("ExternalTripDetail — foreign budget-currency display", () => {
  beforeEach(() => {
    mockTripBaseCurrency = "USD";
    mockExpenses = [];
  });

  it("shows header totals in the selected currency with a kip equivalent line", () => {
    const tree = renderDetail();
    // Planned 52,800,000 / 16,500 = 3,200 USD
    expect(textOf(tree, "external-planned-total")).toContain("USD");
    expect(textOf(tree, "external-planned-total")).toContain("3,200");
    expect(textOf(tree, "external-planned-total-kip")).toContain("52,800,000");
    expect(textOf(tree, "external-planned-total-kip")).toContain("₭");
  });

  it("shows total cash in the selected currency with a kip equivalent", () => {
    const tree = renderDetail();
    // Total cash 33,000,000 / 16,500 = 2,000 USD (≈ ₭33,000,000)
    const cash = textOf(tree, "text-total-cash");
    expect(cash).toContain("USD");
    expect(cash).toContain("2,000");
    expect(cash).toContain("33,000,000");
    expect(cash).toContain("₭");
  });

  it("shows day subtotals in the selected currency with a kip line", () => {
    mockExpenses = [
      {
        id: 900,
        tripId: 7,
        category: "ຄ່າອາຫານ",
        expenseDate: "2026-04-01",
        dayNumber: 1,
        timeSlot: "noon",
        amountPaid: 100,
        currency: "USD",
        amountLak: 1_650_000,
        remark: "Burger King",
        activityName: null,
        attachments: [],
      },
    ];
    const tree = renderDetail();
    const all = tree.root
      .findAllByType(Text)
      .map((n) => {
        const c = n.props.children as unknown;
        return Array.isArray(c) ? c.join("") : String(c ?? "");
      });
    // Day 1 total 1,650,000 / 16,500 = 100 USD primary, kip below
    expect(all.some((s) => s.includes("ລວມ:") && s.includes("USD") && s.includes("100"))).toBe(true);
    expect(all.some((s) => s.includes("1,650,000") && s.includes("₭"))).toBe(true);
    expect(all.some((s) => s.includes("ລວມ:") && s.includes("₭"))).toBe(false);
  });

  it("keeps kip-only display for a LAK-base plan", () => {
    mockTripBaseCurrency = "LAK";
    const tree = renderDetail();
    expect(textOf(tree, "external-planned-total")).toContain("₭");
    expect(textOf(tree, "external-planned-total")).toContain("52,800,000");
    expect(textOf(tree, "external-planned-total")).not.toContain("USD");
    expect(tree.root.findAllByProps({ testID: "external-planned-total-kip" })).toHaveLength(0);

    const cash = textOf(tree, "text-total-cash");
    expect(cash).toContain("₭");
    expect(cash).toContain("33,000,000");
    expect(cash).not.toContain("USD");
  });
});
