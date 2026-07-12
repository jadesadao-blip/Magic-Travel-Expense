/**
 * Tests for the ?edit=plan deep-link auto-open on the external trip detail
 * screen (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The external plan list's owner-only long-press menu deep-links to
 * /(home)/external/:id?edit=plan and the detail screen must auto-open the
 * full edit-plan dialog — but ONLY for the plan owner. A non-owner who
 * crafts the same navigation params must land on the plain detail page.
 * This mirrors the web list → detail ?edit=plan flow.
 *
 * Covered
 *   ✓ owner + ?edit=plan → the edit-plan modal auto-opens, seeded from the plan
 *   ✓ the edit param is cleared via router.setParams (runs once, ref-guarded)
 *   ✓ NON-owner + ?edit=plan → the modal stays closed (param still cleared)
 *   ✓ no edit param → the modal stays closed and setParams is never called
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockSetParams = jest.fn();
let mockParams: Record<string, string> = { id: "7" };
let mockIsOwner = true;

// ── module mocks (must precede any component import) ──────────────────────────

const mockTripData = {
  trip: {
    id: 7,
    tripName: "Phuket Retreat",
    destination: "Phuket",
    startDate: "2026-04-01",
    endDate: "2026-04-05",
    baseCurrency: "LAK",
    totalCash: 5_000_000,
    exchangeRates: [{ currency: "THB", rate: 600 }],
    get isOwner() {
      return mockIsOwner;
    },
    permission: "EDIT",
  },
  activities: [],
  expenses: [],
  summary: {
    plannedTotal: 3_000_000,
    actualTotal: 1_000_000,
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
    refetch: jest.fn().mockResolvedValue({}),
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
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    setParams: mockSetParams,
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
  showConfirm: jest.fn(),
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

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderDetail(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<ExternalTripDetail />);
  });
  return tree;
}

function editPlanModalVisible(tree: ReactTestRenderer): boolean {
  const modal = tree.root.findByProps({ testID: "modal-edit-plan" });
  return modal.props.visible === true;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — ?edit=plan deep link", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = { id: "7" };
    mockIsOwner = true;
  });

  it("auto-opens the edit-plan modal for the OWNER, seeded from the plan", () => {
    mockParams = { id: "7", edit: "plan" };
    const tree = renderDetail();

    expect(editPlanModalVisible(tree)).toBe(true);
    // Seeded with the plan's current name (same editor the header button opens).
    const nameInput = tree.root.findByProps({ testID: "external-edit-plan-name" });
    expect(nameInput.props.value).toBe("Phuket Retreat");
  });

  it("clears the edit param once handled (ref-guarded, runs once)", () => {
    mockParams = { id: "7", edit: "plan" };
    const tree = renderDetail();

    expect(mockSetParams).toHaveBeenCalledTimes(1);
    expect(mockSetParams).toHaveBeenCalledWith({ edit: undefined });

    // A re-render with the param still present must not re-trigger.
    act(() => {
      tree.update(<ExternalTripDetail />);
    });
    expect(mockSetParams).toHaveBeenCalledTimes(1);
  });

  it("does NOT open the modal for a NON-owner even with ?edit=plan", () => {
    mockIsOwner = false;
    mockParams = { id: "7", edit: "plan" };
    const tree = renderDetail();

    expect(editPlanModalVisible(tree)).toBe(false);
    // The param is still consumed so it cannot linger and re-fire.
    expect(mockSetParams).toHaveBeenCalledWith({ edit: undefined });
  });

  it("stays closed and never touches params when no edit param is present", () => {
    const tree = renderDetail();

    expect(editPlanModalVisible(tree)).toBe(false);
    expect(mockSetParams).not.toHaveBeenCalled();
  });
});
