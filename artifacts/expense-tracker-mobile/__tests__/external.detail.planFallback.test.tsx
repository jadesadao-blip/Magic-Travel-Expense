/**
 * Plan-baseline fallback on the External plan detail screen
 * (artifacts/expense-tracker-mobile/app/(home)/external/[id].tsx).
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * For External users, recording an activity and recording an expense are the
 * same action, so many plans have no separate planned activities and
 * plannedTotal is 0. In that case the "Plan" figure must fall back to the money
 * the user brought (trip.totalCash) so Remaining and the budget bar stay
 * meaningful instead of showing ₭0 planned / negative remaining.
 */

let mockPlannedTotal = 0;

const mockTripData = {
  trip: {
    id: 9,
    tripName: "Field Plan",
    destination: "Vientiane",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    baseCurrency: "LAK",
    exchangeRates: [],
    totalCash: 5_000_000,
    permission: "OWNER",
    isOwner: true,
  },
  activities: [],
  expenses: [],
  summary: {
    get plannedTotal() {
      return mockPlannedTotal;
    },
    actualTotal: 2_000_000,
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
  useLocalSearchParams: () => ({ id: "9" }),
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

describe("ExternalTripDetail — plan baseline fallback", () => {
  beforeEach(() => {
    mockPlannedTotal = 0;
  });

  it("falls back to total cash for the Plan figure when plannedTotal is 0", () => {
    const tree = renderDetail();
    // plannedTotal 0 → falls back to totalCash 5,000,000
    expect(textOf(tree, "external-planned-total")).toContain("5,000,000");
    // remaining = 5,000,000 − 2,000,000 actual = 3,000,000
    expect(textOf(tree, "external-remaining-total")).toContain("3,000,000");
  });

  it("uses plannedTotal directly when it is set", () => {
    mockPlannedTotal = 8_000_000;
    const tree = renderDetail();
    expect(textOf(tree, "external-planned-total")).toContain("8,000,000");
    // remaining = 8,000,000 − 2,000,000 = 6,000,000
    expect(textOf(tree, "external-remaining-total")).toContain("6,000,000");
  });
});
