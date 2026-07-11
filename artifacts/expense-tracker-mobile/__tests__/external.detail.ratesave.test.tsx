/**
 * Tests for the exchange-rate save flow on the external trip detail screen
 * (app/(home)/external/[id].tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The rate editor modal lets the user add, remove, and edit exchange rates.
 * Saving calls `updateTrip.mutateAsync({ tripId, data: { exchangeRates } })`
 * and then closes the modal and invalidates queries. None of these mutation
 * paths had automated coverage, so a regression could silently send wrong
 * payloads to the API or leave the modal open after a failed save.
 *
 * Strategy
 * --------
 * The component is rendered with react-test-renderer (same pattern as the
 * sibling tests in external.detail.test.tsx). We press the "open rates"
 * button to open the modal, interact with the draft-rate inputs/buttons,
 * then press "save" and assert:
 *   - the mutateAsync spy received the correct payload
 *   - invalidateQueries was called (query refresh)
 *   - the modal closed (ratesModalOpen → false clears from tree)
 *
 * For failure paths we reject the mutateAsync spy, then check that showAlert
 * was called and the modal remains open (save button still present).
 *
 * Covered
 *   ✓ adding a new rate calls updateTrip with the correct payload
 *   ✓ removing an existing rate calls updateTrip without that currency
 *   ✓ editing an existing rate value calls updateTrip with the new value
 *   ✓ modal closes and queries are invalidated after a successful save
 *   ✓ invalid rate (≤ 0) prevents addDraftRate (rate stays in newRate only)
 *   ✓ duplicate currency is rejected (showAlert, not added to draft)
 *   ✓ save failure shows alert and leaves the save button accessible
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockUpdateTrip = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockExpenseSheetProps: Array<Record<string, unknown>> = [];

const INITIAL_RATES = [
  { currency: "USD", rate: 20_000 },
  { currency: "THB", rate: 580 },
];

// ── module mocks ───────────────────────────────────────────────────────────────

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
    data: {
      trip: {
        id: 7,
        tripName: "Bangkok Trip",
        destination: "Bangkok",
        startDate: "2026-04-01",
        endDate: "2026-04-05",
        baseCurrency: "LAK",
        permission: "OWNER",
        isOwner: true,
        exchangeRates: [
          { currency: "USD", rate: 20_000 },
          { currency: "THB", rate: 580 },
        ],
      },
      activities: [],
      expenses: [],
      summary: {
        plannedTotal: 5_000_000,
        actualTotal: 3_000_000,
        byActivity: [],
        byCategory: [],
        currencyTotals: [],
      },
    },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
  useCreateExternalActivity: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
  useUpdateExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalActivity: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useDeleteExternalExpense: () => ({ mutateAsync: jest.fn().mockResolvedValue({}) }),
  useUpdateExternalTrip: () => ({
    mutateAsync: mockUpdateTrip,
    isPending: false,
  }),
  useRemapExternalCurrency: () => ({
    mutateAsync: jest.fn().mockResolvedValue({}),
    isPending: false,
  }),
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
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
  showConfirm: (
    _title: string,
    _message: string | undefined,
    onConfirm: () => void,
  ) => onConfirm(),
}));

jest.mock("@/components/ExternalExpenseSheet", () => ({
  ExternalExpenseSheet: (props: Record<string, unknown>) => {
    mockExpenseSheetProps.push(props);
    return null;
  },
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
    muted: "#f3f4f6",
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

// ── imports (after mocks) ──────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import ExternalTripDetail from "../app/(home)/external/[id]";

// ── helpers ────────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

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

async function pressAsync(tree: ReactTestRenderer, testID: string) {
  const onPress = tree.root.findByProps({ testID }).props.onPress as () => void;
  await act(async () => {
    onPress();
    await flushPromises();
  });
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID }).props
    .onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

function isSaveButtonPresent(tree: ReactTestRenderer): boolean {
  return tree.root.findAllByProps({ testID: "external-edit-plan-save" }).length > 0;
}

function isSaveButtonDisabled(tree: ReactTestRenderer): boolean {
  return (
    tree.root.findByProps({ testID: "external-edit-plan-save" }).props.disabled ===
    true
  );
}

// ── tests ──────────────────────────────────────────────────────────────────────

describe("ExternalTripDetail — exchange rate save flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockExpenseSheetProps.length = 0;
    mockUpdateTrip.mockResolvedValue({});
  });

  it("adding a new rate calls updateTrip with the correct payload", async () => {
    const tree = renderDetail();

    // Open the rates modal (starts with USD + THB already loaded from trip data)
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Add a new EUR rate
    typeText(tree, "external-new-rate-currency", "EUR");
    typeText(tree, "external-new-rate-value", "22000");
    press(tree, "external-add-rate");

    // Save
    await pressAsync(tree, "external-edit-plan-save");

    expect(mockUpdateTrip).toHaveBeenCalledWith({
      tripId: 7,
      data: {
        exchangeRates: expect.arrayContaining([
          { currency: "USD", rate: 20_000 },
          { currency: "THB", rate: 580 },
          { currency: "EUR", rate: 22_000 },
        ]),
      },
    });

    // Queries must be refreshed so the UI reflects the new rates
    expect(mockInvalidateQueries).toHaveBeenCalled();
  });

  it("removing an existing rate calls updateTrip without that currency", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Remove THB
    press(tree, "external-remove-rate-THB");

    await pressAsync(tree, "external-edit-plan-save");

    const call = mockUpdateTrip.mock.calls[0][0] as {
      tripId: number;
      data: { exchangeRates: Array<{ currency: string; rate: number }> };
    };
    expect(call.tripId).toBe(7);
    // THB must be gone; USD must remain
    const currencies = call.data.exchangeRates.map((r) => r.currency);
    expect(currencies).toContain("USD");
    expect(currencies).not.toContain("THB");
  });

  it("editing an existing rate value calls updateTrip with the new value", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Change USD rate from 20,000 to 21,500
    typeText(tree, "external-rate-input-USD", "21500");

    await pressAsync(tree, "external-edit-plan-save");

    expect(mockUpdateTrip).toHaveBeenCalledWith({
      tripId: 7,
      data: {
        exchangeRates: expect.arrayContaining([
          expect.objectContaining({ currency: "USD", rate: 21_500 }),
        ]),
      },
    });
  });

  it("modal closes and queries are invalidated after a successful save", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // The save button must be visible while the modal is open
    expect(isSaveButtonPresent(tree)).toBe(true);

    // The merged edit-plan modal sends a diff-only payload, so make a rate
    // change to ensure the mutation actually fires.
    typeText(tree, "external-rate-input-USD", "21500");

    await pressAsync(tree, "external-edit-plan-save");

    // After a successful save the modal closes (save button gone from tree)
    expect(isSaveButtonPresent(tree)).toBe(false);
    expect(mockInvalidateQueries).toHaveBeenCalledTimes(2); // trip + list
  });

  it("save failure shows alert and leaves the save button accessible", async () => {
    mockUpdateTrip.mockRejectedValueOnce(new Error("network error"));

    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    expect(isSaveButtonPresent(tree)).toBe(true);

    // Diff-only payload: change a rate so the mutation fires (and fails).
    typeText(tree, "external-rate-input-USD", "21500");

    await pressAsync(tree, "external-edit-plan-save");

    // Alert must fire to tell the user what went wrong
    expect(mockShowAlert).toHaveBeenCalled();

    // Queries must NOT be invalidated — nothing changed on the server
    expect(mockInvalidateQueries).not.toHaveBeenCalled();

    // Modal stays open so the user can retry
    expect(isSaveButtonPresent(tree)).toBe(true);
  });

  it("invalid rate value (zero) prevents the rate from being added to the draft", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Attempt to add a rate with value 0 (invalid)
    typeText(tree, "external-new-rate-currency", "SGD");
    typeText(tree, "external-new-rate-value", "0");
    press(tree, "external-add-rate");

    // The invalid rate must NOT appear in the modal (no SGD input field)
    const sgdInputs = tree.root.findAllByProps({
      testID: "external-rate-input-SGD",
    });
    expect(sgdInputs).toHaveLength(0);

    // showAlert must have been called to inform the user
    expect(mockShowAlert).toHaveBeenCalled();
  });

  it("clearing an existing rate disables save and prevents the update from firing", async () => {
    const tree = renderDetail();

    // Open the rates modal (USD + THB pre-loaded from trip data)
    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Save is enabled while every rate is valid
    expect(isSaveButtonDisabled(tree)).toBe(false);

    // Clear the existing USD rate input (leave it blank)
    typeText(tree, "external-rate-input-USD", "");

    // The save button must now be disabled — a blank rate is invalid
    expect(isSaveButtonDisabled(tree)).toBe(true);

    // Even if the press handler is invoked, the update must NOT fire
    await pressAsync(tree, "external-edit-plan-save");
    expect(mockUpdateTrip).not.toHaveBeenCalled();

    // The user is warned instead of silently persisting a zero rate
    expect(mockShowAlert).toHaveBeenCalled();
  });

  it("setting an existing rate to zero disables save and prevents the update", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    expect(isSaveButtonDisabled(tree)).toBe(false);

    // Set the existing USD rate to 0 (invalid)
    typeText(tree, "external-rate-input-USD", "0");

    expect(isSaveButtonDisabled(tree)).toBe(true);

    await pressAsync(tree, "external-edit-plan-save");
    expect(mockUpdateTrip).not.toHaveBeenCalled();
  });

  it("duplicate currency is rejected and the existing rate is preserved", async () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");

    // Attempt to add USD again (already in the draft list)
    typeText(tree, "external-new-rate-currency", "USD");
    typeText(tree, "external-new-rate-value", "99000");
    press(tree, "external-add-rate");

    // showAlert must fire with the duplicate warning
    expect(mockShowAlert).toHaveBeenCalled();

    // Diff-only payload: change THB so the save actually fires, then assert
    // the USD rate is still the original (the duplicate attempt was dropped).
    typeText(tree, "external-rate-input-THB", "600");

    // Save — must still send the original USD rate (not the duplicate attempt)
    await pressAsync(tree, "external-edit-plan-save");

    const call = mockUpdateTrip.mock.calls[0][0] as {
      data: { exchangeRates: Array<{ currency: string; rate: number }> };
    };
    const usdRates = call.data.exchangeRates.filter((r) => r.currency === "USD");
    expect(usdRates).toHaveLength(1);
    expect(usdRates[0].rate).toBe(20_000); // original rate, not 99,000
  });

  it("cancel closes the modal without calling updateTrip", () => {
    const tree = renderDetail();

    press(tree, "external-edit-btn");
    press(tree, "external-chooser-edit-plan");
    expect(isSaveButtonPresent(tree)).toBe(true);

    press(tree, "external-edit-plan-cancel");

    expect(mockUpdateTrip).not.toHaveBeenCalled();
    expect(isSaveButtonPresent(tree)).toBe(false);
  });
});
