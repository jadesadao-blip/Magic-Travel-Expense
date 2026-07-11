/**
 * Tests that an ALREADY-OPEN external expense sheet re-derives its conversion
 * (rateMap) when fresh `exchangeRates` props arrive — without remounting.
 *
 * WHY THIS TEST EXISTS
 * ────────────────────
 * The rate editor and the expense form can be interleaved: a user may have the
 * sheet mounted while the trip's exchange rates change underneath it (e.g. the
 * owner edits a rate, the trip query refetches, and the new rates flow into the
 * still-open sheet as props). The sheet builds `rateMap` via
 * `useMemo(..., [exchangeRates])`, and `applyCurrency` reads that map to fill the
 * exchange-rate field. If a regression memoised incorrectly (stale deps, frozen
 * map), the open form would keep converting at the OLD rate.
 *
 * These tests re-render the same mounted instance with updated `exchangeRates`
 * and assert the derived rate + kip total reflect the NEW props.
 *
 * Covered
 *   ✓ re-selecting a currency after a rate update uses the NEW rate (rateMap rebuilt)
 *   ✓ the kip total reflects the new rate without remounting
 *   ✓ a currency that gains a rate only in the updated props is now derivable
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

const mockCreateExpense = jest.fn().mockResolvedValue({});
const mockUpdateExpense = jest.fn().mockResolvedValue({});
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockShowAlert = jest.fn();
const mockOnClose = jest.fn();
const mockRequestUpload = jest.fn();
const mockScanReceipt = jest.fn();

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false }),
  getGetStorageObjectQueryKey: (p: string) => ["storage-object", p],
  useScanReceipt: () => ({ mutateAsync: mockScanReceipt }),
  useRequestUploadUrl: () => ({ mutateAsync: mockRequestUpload }),
  useCreateExternalExpense: () => ({ mutateAsync: mockCreateExpense, isPending: false }),
  useUpdateExternalExpense: () => ({ mutateAsync: mockUpdateExpense, isPending: false }),
  getGetExternalTripQueryKey: (id: number) => ["external-trip", id],
  getListExternalTripsQueryKey: () => ["external-trips"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: (...args: unknown[]) => mockShowAlert(...args),
}));

jest.mock("@/utils/date", () => ({
  todayString: () => "2026-04-02",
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
    secondary: "#f3f4f6",
    input: "#f9fafb",
    radius: 8,
    radiusInput: 6,
  }),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import { ExternalExpenseSheet } from "../components/ExternalExpenseSheet";
import type { ExternalExchangeRate } from "@workspace/api-client-react";

// ── helpers ───────────────────────────────────────────────────────────────────

// Renders (or, when called again, lets the caller re-render) the sheet with the
// given exchange rates. Critically, `visible`, `tripId`, and `expense` stay
// constant across re-renders so the seeding useEffect (deps [visible, expense])
// does NOT re-run and wipe the entered amount — isolating the rateMap behaviour.
function renderSheet(
  rates: ExternalExchangeRate[],
  baseCurrency = "LAK",
): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ExternalExpenseSheet
        visible
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={rates}
        baseCurrency={baseCurrency}
        expense={null}
        onClose={mockOnClose}
      />,
    );
  });
  return tree;
}

function updateRates(
  tree: ReactTestRenderer,
  rates: ExternalExchangeRate[],
  baseCurrency = "LAK",
) {
  act(() => {
    tree.update(
      <ExternalExpenseSheet
        visible
        tripId={7}
        tripStartDate="2026-01-01"
        tripEndDate="2026-01-05"
        exchangeRates={rates}
        baseCurrency={baseCurrency}
        expense={null}
        onClose={mockOnClose}
      />,
    );
  });
}

function joinChildren(children: unknown): string {
  return ([] as unknown[])
    .concat(children as unknown[])
    .flat(Infinity)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join("");
}

function totalText(tree: ReactTestRenderer): string {
  const node = tree.root.findByProps({ testID: "external-amount-lak" });
  return joinChildren(node.props.children);
}

function inputValue(tree: ReactTestRenderer, testID: string): string {
  return tree.root.findByProps({ testID }).props.value as string;
}

function typeText(tree: ReactTestRenderer, testID: string, value: string) {
  const onChangeText = tree.root.findByProps({ testID }).props
    .onChangeText as (v: string) => void;
  act(() => onChangeText(value));
}

// Selects a currency chip by its visible "<symbol> <code>" label by walking up
// from the matching <Text> to the enclosing pressable that owns onPress.
function selectCurrency(tree: ReactTestRenderer, label: string) {
  const txt = tree.root
    .findAllByType(Text)
    .find((n) => joinChildren(n.props.children) === label);
  if (!txt) throw new Error(`currency chip not found: ${label}`);
  let node: typeof txt | null = txt;
  while (node && typeof node.props?.onPress !== "function") {
    node = node.parent as typeof txt | null;
  }
  if (!node) throw new Error(`pressable not found for chip: ${label}`);
  act(() => {
    (node!.props.onPress as () => void)();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExternalExpenseSheet — live rate refresh on an open sheet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("re-derives the THB rate from updated exchangeRates without remounting", () => {
    // Open with THB at 600, select it (fills rate from rateMap), enter 100.
    const tree = renderSheet([{ currency: "THB", rate: 600 }]);
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");

    expect(inputValue(tree, "external-input-rate")).toBe("600");
    expect(totalText(tree)).toContain("60,000");

    // The trip's THB rate is edited elsewhere; new rates flow in as props on the
    // SAME mounted instance (no remount, amount preserved).
    updateRates(tree, [{ currency: "THB", rate: 700 }]);

    // The amount the user typed survives the prop change (seeding effect did not
    // re-run because visible/expense are unchanged).
    expect(inputValue(tree, "external-input-amount")).toBe("100");

    // Re-selecting THB must read the rebuilt rateMap and pick up the NEW rate,
    // not the stale 600 — proving the useMemo recomputed on the new props.
    selectCurrency(tree, "฿ THB");
    expect(inputValue(tree, "external-input-rate")).toBe("700");

    // 100 × 700 = 70,000 kip — the live total reflects the refreshed rate.
    expect(totalText(tree)).toContain("70,000");
    expect(totalText(tree)).not.toContain("60,000");
  });

  it("auto-updates the rate + kip total when fresh rates arrive WITHOUT re-selecting", () => {
    // Open with THB at 600, select it (auto-fills the rate), enter 100.
    const tree = renderSheet([{ currency: "THB", rate: 600 }]);
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");

    expect(inputValue(tree, "external-input-rate")).toBe("600");
    expect(totalText(tree)).toContain("60,000");

    // A fresh THB rate flows in as props on the SAME instance. The user has NOT
    // re-selected the currency — the rate + total must refresh automatically.
    updateRates(tree, [{ currency: "THB", rate: 700 }]);

    expect(inputValue(tree, "external-input-rate")).toBe("700");
    expect(totalText(tree)).toContain("70,000");
    expect(totalText(tree)).not.toContain("60,000");
  });

  it("does NOT clobber a manually-overridden rate when fresh rates arrive", () => {
    // Open with THB at 600, select it, then manually override the rate to 650.
    const tree = renderSheet([{ currency: "THB", rate: 600 }]);
    selectCurrency(tree, "฿ THB");
    typeText(tree, "external-input-amount", "100");
    typeText(tree, "external-input-rate", "650");

    expect(inputValue(tree, "external-input-rate")).toBe("650");
    expect(totalText(tree)).toContain("65,000");

    // Fresh THB rate arrives, but the user's manual override must be preserved.
    updateRates(tree, [{ currency: "THB", rate: 700 }]);

    expect(inputValue(tree, "external-input-rate")).toBe("650");
    expect(totalText(tree)).toContain("65,000");
  });

  it("derives a rate for a currency that only gains one in the updated props", () => {
    // The picker only offers unrated currencies via the base chip, so the
    // trip's base is USD with no trip rate yet. Selecting USD shows the
    // no-rate warning and resets the rate to 1.
    const tree = renderSheet([{ currency: "THB", rate: 600 }], "USD");
    typeText(tree, "external-input-amount", "50");
    selectCurrency(tree, "$ USD");

    expect(inputValue(tree, "external-input-rate")).toBe("1");
    expect(tree.root.findByProps({ testID: "external-rate-warning" })).toBeTruthy();

    // A USD rate is now configured on the trip and arrives via props.
    updateRates(
      tree,
      [
        { currency: "THB", rate: 600 },
        { currency: "USD", rate: 21_000 },
      ],
      "USD",
    );

    // Re-selecting USD derives the freshly available rate from the rebuilt map.
    selectCurrency(tree, "$ USD");
    expect(inputValue(tree, "external-input-rate")).toBe("21000");
    // 50 × 21,000 = 1,050,000 kip.
    expect(totalText(tree)).toContain("1,050,000");
    // …and the no-rate warning is gone now that a real rate exists.
    expect(() =>
      tree.root.findByProps({ testID: "external-rate-warning" }),
    ).toThrow();
  });
});
