/**
 * Tests for the read-only expense DETAIL VIEW on the external trip detail screen
 * (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * External users could record an expense but only had Edit/Delete actions — no
 * way to OPEN a recorded expense and see its details or attached receipt. Each
 * expense row's content is now a Pressable that opens a read-only detail modal.
 *
 * The crux of the feature is that opening the detail must NOT trigger the row's
 * Edit or Delete actions — those remain sibling Pressables outside the tap area.
 *
 * Covered
 *   ✓ tapping an expense row opens the read-only detail modal with its fields
 *   ✓ opening the detail does NOT delete the expense
 *   ✓ tapping an attachment opens the receipt viewer (sets its objectPath)
 */

const mockDeleteExpense = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);

const mockTripData = {
  trip: {
    id: 7,
    tripName: "Phuket Retreat",
    destination: "Phuket",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    baseCurrency: "LAK",
    exchangeRates: [],
  },
  activities: [],
  expenses: [
    {
      id: 201,
      tripId: 7,
      activityId: null,
      activityName: "Airport transfer",
      category: "Taxi fare",
      timeSlot: "morning",
      expenseDate: "2026-04-02",
      amountPaid: 250_000,
      currency: "LAK",
      exchangeRate: null,
      amountLak: 250_000,
      remark: "From airport to hotel",
      attachments: [{ fileUrl: "/uploads/receipt-201.jpg", fileType: "image/jpeg" }],
    },
  ],
  summary: {
    plannedTotal: 0,
    actualTotal: 250_000,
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
  useDeleteExternalExpense: () => ({ mutateAsync: mockDeleteExpense }),
  useUpdateExternalTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useRemapExternalCurrency: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  useDeleteTrip: () => ({ mutateAsync: jest.fn().mockResolvedValue({}), isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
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
  showConfirm: (
    _title: string,
    _message: string | undefined,
    onConfirm: () => void,
  ) => onConfirm(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: () => null,
}));

const mockReceiptViewerProps: Array<Record<string, unknown>> = [];
jest.mock("@/components/ReceiptViewerModal", () => ({
  ReceiptViewerModal: (props: Record<string, unknown>) => {
    mockReceiptViewerProps.push(props);
    return null;
  },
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
import ExternalTripDetail from "../app/(home)/external/[id]";

function renderDetail(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripDetail />);
  });
  return tree;
}

function press(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  act(() => onPress());
}

function queryByTestID(tree: ReactTestRenderer, testID: string) {
  return tree.root.findAllByProps({ testID });
}

describe("ExternalTripDetail — read-only expense detail view", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockReceiptViewerProps.length = 0;
  });

  it("opens the read-only detail modal with expense fields when the row is tapped", () => {
    const tree = renderDetail();

    expect(queryByTestID(tree, "external-detail-category")).toHaveLength(0);

    press(tree, "external-expense-open-201");

    expect(tree.root.findByProps({ testID: "external-detail-category" }).props.children).toBe(
      "Taxi fare",
    );
    expect(
      tree.root.findByProps({ testID: "external-detail-amount" }).props.children,
    ).toContain("250,000");
  });

  it("does not delete the expense when opening the detail view", () => {
    const tree = renderDetail();

    press(tree, "external-expense-open-201");

    expect(mockDeleteExpense).not.toHaveBeenCalled();
  });

  it("opens the receipt viewer with the attachment path when a thumbnail is tapped", () => {
    const tree = renderDetail();

    press(tree, "external-expense-open-201");
    press(tree, "external-detail-attachment-0");

    const last = mockReceiptViewerProps[mockReceiptViewerProps.length - 1];
    expect(last.objectPath).toBe("/uploads/receipt-201.jpg");
  });

  it("shows only kip for a LAK expense in the detail modal (no currency code)", () => {
    const tree = renderDetail();

    press(tree, "external-expense-open-201");

    const amount = tree.root.findByProps({ testID: "external-detail-amount" }).props
      .children as string;
    expect(amount).toBe("₭250,000");
    expect(amount).not.toContain("LAK");
    expect(amount).not.toContain("≈");
  });

  it("shows the paid foreign currency and kip equivalent for a non-LAK expense", () => {
    mockTripData.expenses[0].currency = "USD";
    mockTripData.expenses[0].amountPaid = 50;
    mockTripData.expenses[0].amountLak = 1_000_000;

    const tree = renderDetail();

    press(tree, "external-expense-open-201");

    const amount = tree.root.findByProps({ testID: "external-detail-amount" }).props
      .children as string;
    expect(amount).toContain("USD 50");
    const sub = tree.root.findByProps({ testID: "external-detail-amount-sub" }).props
      .children as string;
    expect(sub).toContain("≈ ₭1,000,000");

    mockTripData.expenses[0].currency = "LAK";
    mockTripData.expenses[0].amountPaid = 250_000;
    mockTripData.expenses[0].amountLak = 250_000;
  });
});
