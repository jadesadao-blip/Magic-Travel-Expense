/**
 * Unit tests for date-field validation in the new-trip screen
 * (app/(home)/trip/new.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The start/end date TextInputs use `formatDateInput` which strips non-digit
 * characters via `\D`.  Previously there was no feedback to the user when a
 * character was silently dropped.  These tests verify that an inline error
 * message appears when a non-numeric character is typed and disappears once
 * valid digits are entered.
 *
 * Covered
 *   ✓ typing a letter into the start-date field shows an inline error
 *   ✓ the start-date field value keeps only the numeric portion
 *   ✓ typing a letter into the end-date field shows an inline error
 *   ✓ the end-date field value keeps only the numeric portion
 *   ✓ error disappears when the user corrects to valid digits (start date)
 *   ✓ error disappears when the user corrects to valid digits (end date)
 *   ✓ no error is shown for a fully numeric date string
 *   ✓ pure-alphabetic input leaves the field empty and shows an error
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockCreateTrip = jest.fn().mockResolvedValue({ id: 1 });
const mockUpdateUser = jest.fn().mockResolvedValue({ id: 1, fullName: "Test" });
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockSetQueryData = jest.fn();
const mockReplace = jest.fn();
const mockShowAlert = jest.fn();
const mockGetQueryData = jest.fn(() => undefined);

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useCreateTrip: () => ({ mutateAsync: mockCreateTrip, isPending: false }),
  useListTemplates: () => ({ data: [] }),
  useUpdateCurrentUser: () => ({ mutateAsync: mockUpdateUser }),
  BASE_CURRENCIES: ["LAK", "USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD"],
  EXCHANGE_RATE_CURRENCIES: ["USD", "CNY", "VND", "THB", "EUR", "JPY", "KRW", "SGD"],
  getGetCurrentUserQueryKey: () => ["current-user"],
  getListTripsQueryKey: () => ["trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: mockGetQueryData,
    setQueryData: mockSetQueryData,
    invalidateQueries: mockInvalidateQueries,
  }),
  useQuery: () => ({ data: [], isLoading: false }),
}));

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    card: "#fff",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#fff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    secondary: "#f1f5f9",
    input: "#f9fafb",
    destructive: "#ef4444",
    radius: 8,
    radiusInput: 6,
    radiusCard: 12,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import NewTripScreen from "../app/(home)/trip/new";

// ── helpers ───────────────────────────────────────────────────────────────────

function renderNew(): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<NewTripScreen />);
  });
  return tree;
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const el = tree.root.findByProps({ testID });
  const onChangeText = el.props.onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

function getInputValue(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
}

function hasError(tree: ReactTestRenderer, errorTestID: string): boolean {
  return tree.root.findAllByProps({ testID: errorTestID }).length > 0;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("NewTripScreen — start-date invalid-char rejection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows an inline error when a letter is typed into the start-date field", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-start-date", "2026a");

    expect(hasError(tree, "date-error-start")).toBe(true);
    const errorEl = tree.root.findByProps({ testID: "date-error-start" });
    expect(String(errorEl.props.children).trim().length).toBeGreaterThan(0);
  });

  it("strips the non-numeric character and keeps only digits in the start-date field", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-start-date", "2026a");

    expect(getInputValue(tree, "new-trip-start-date")).toBe("2026");
  });

  it("leaves the start-date field empty when only non-numeric chars are typed", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-start-date", "abc");

    expect(getInputValue(tree, "new-trip-start-date")).toBe("");
    expect(hasError(tree, "date-error-start")).toBe(true);
  });

  it("clears the error once the user corrects to valid numeric input", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-start-date", "2026a");
    expect(hasError(tree, "date-error-start")).toBe(true);

    typeText(tree, "new-trip-start-date", "20260601");
    expect(hasError(tree, "date-error-start")).toBe(false);
  });

  it("does not show an error for a fully numeric date string", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-start-date", "20260601");

    expect(hasError(tree, "date-error-start")).toBe(false);
    expect(getInputValue(tree, "new-trip-start-date")).toBe("2026-06-01");
  });
});

describe("NewTripScreen — end-date invalid-char rejection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows an inline error when a letter is typed into the end-date field", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-end-date", "2026b");

    expect(hasError(tree, "date-error-end")).toBe(true);
    const errorEl = tree.root.findByProps({ testID: "date-error-end" });
    expect(String(errorEl.props.children).trim().length).toBeGreaterThan(0);
  });

  it("strips the non-numeric character and keeps only digits in the end-date field", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-end-date", "2026b");

    expect(getInputValue(tree, "new-trip-end-date")).toBe("2026");
  });

  it("leaves the end-date field empty when only non-numeric chars are typed", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-end-date", "xyz");

    expect(getInputValue(tree, "new-trip-end-date")).toBe("");
    expect(hasError(tree, "date-error-end")).toBe(true);
  });

  it("clears the error once the user corrects to valid numeric input", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-end-date", "2026b");
    expect(hasError(tree, "date-error-end")).toBe(true);

    typeText(tree, "new-trip-end-date", "20260630");
    expect(hasError(tree, "date-error-end")).toBe(false);
  });

  it("does not show an error for a fully numeric date string", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-end-date", "20260630");

    expect(hasError(tree, "date-error-end")).toBe(false);
    expect(getInputValue(tree, "new-trip-end-date")).toBe("2026-06-30");
  });
});

describe("NewTripScreen — date field independence", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("an error in the start-date field does not affect the end-date field", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-start-date", "bad!");

    expect(hasError(tree, "date-error-start")).toBe(true);
    expect(hasError(tree, "date-error-end")).toBe(false);
  });

  it("an error in the end-date field does not affect the start-date field", () => {
    const tree = renderNew();

    typeText(tree, "new-trip-end-date", "oops");

    expect(hasError(tree, "date-error-end")).toBe(true);
    expect(hasError(tree, "date-error-start")).toBe(false);
  });
});
