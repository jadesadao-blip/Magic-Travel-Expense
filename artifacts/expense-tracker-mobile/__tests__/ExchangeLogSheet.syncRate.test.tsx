/**
 * Tests for the exchange-rate profile-sync behavior added to ExchangeLogSheet.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * When a user saves an exchange-log entry (create or edit), the implied LAK
 * rate for the non-LAK currency should be PATCHed back to the user profile via
 * updateUser({ data: { defaultExchangeRates: [...] } }) so that new-trip opens
 * always show the freshest rates.
 *
 * Covered
 *   ✓ FCY→LAK log: updateUser called with rateValue as the LAK rate for the FCY
 *   ✓ LAK→FCY log: updateUser called with 1/rateValue as the LAK rate for the FCY
 *   ✓ FCY→FCY log: updateUser NOT called (can't derive a LAK rate)
 *   ✓ Upsert: existing rate for the same currency is replaced
 *   ✓ Append: new currency entry added when not present in cached rates
 *   ✓ Cache write: queryClient.setQueryData called with the updated user
 *   ✓ Best-effort: if updateUser throws, onClose is still called
 *   ✓ Edit mode: sync fires on update, not just on create
 */

// ── mock variables ─────────────────────────────────────────────────────────────

const mockCreateLog = jest.fn().mockResolvedValue({});
const mockUpdateLog = jest.fn().mockResolvedValue({});
const mockUpdateUser = jest.fn().mockResolvedValue({ id: 1, fullName: "Test User", defaultExchangeRates: [] });
const mockInvalidateQueries = jest.fn().mockResolvedValue(undefined);
const mockSetQueryData = jest.fn();
const mockOnClose = jest.fn();

let mockCachedUser: unknown = undefined;
const mockGetQueryData = jest.fn((_key: unknown) => mockCachedUser);

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  customFetch: jest.fn().mockResolvedValue({ rate: null, fetchedAt: null }),
  useCreateExchangeLog: () => ({ mutateAsync: mockCreateLog, isPending: false }),
  useUpdateExchangeLog: () => ({ mutateAsync: mockUpdateLog, isPending: false }),
  useUpdateCurrentUser: () => ({ mutateAsync: mockUpdateUser }),
  useRequestUploadUrl: () => ({ mutateAsync: jest.fn() }),
  useGetStorageObject: () => ({ data: null }),
  getGetStorageObjectQueryKey: () => ["storage-object"],
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  getGetCurrentUserQueryKey: () => ["current-user"],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    getQueryData: mockGetQueryData,
    setQueryData: mockSetQueryData,
    invalidateQueries: mockInvalidateQueries,
  }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }),
}));

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#ffffff",
    foreground: "#000000",
    card: "#ffffff",
    cardForeground: "#000000",
    border: "#e5e7eb",
    primary: "#0ea5e9",
    primaryForeground: "#ffffff",
    muted: "#f3f4f6",
    mutedForeground: "#9ca3af",
    accent: "#f3f4f6",
    accentForeground: "#111827",
    destructive: "#ef4444",
    radius: 8,
  }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
}));

jest.mock("@/utils/date", () => ({
  todayString: () => "2026-06-30",
  formatDateInput: (v: string) => v,
}));

jest.mock("@/utils/withInFlightGuard", () => ({
  withInFlightGuard: (fn: () => Promise<void>) => fn,
}));

jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock("@expo/vector-icons", () => ({
  Feather: () => null,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import { ExchangeLogSheet } from "../components/ExchangeLogSheet";
import type { ExchangeLog } from "@workspace/api-client-react";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyProps = Record<string, any>;
function findProps(tree: ReturnType<typeof create>, query: Record<string, unknown>): AnyProps {
  return tree.root.findByProps(query).props as AnyProps;
}

function typeText(tree: ReturnType<typeof create>, testID: string, value: string) {
  act(() => {
    findProps(tree, { testID }).onChangeText(value);
  });
}

async function pressSubmit(tree: ReturnType<typeof create>) {
  await act(async () => {
    findProps(tree, { testID: "exchange-log-submit" }).onPress();
    await flushPromises();
  });
}

function renderCreateSheet() {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <ExchangeLogSheet visible={true} tripId={1} onClose={mockOnClose} />
    );
  });
  return tree;
}

function renderEditSheet(log: Partial<ExchangeLog>) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <ExchangeLogSheet
        visible={true}
        tripId={1}
        onClose={mockOnClose}
        log={log as ExchangeLog}
      />
    );
  });
  return tree;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExchangeLogSheet — sync exchange rate to user profile (FCY→LAK)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
    mockCreateLog.mockResolvedValue({});
    mockUpdateLog.mockResolvedValue({});
    mockUpdateUser.mockResolvedValue({ id: 1, fullName: "Test User", defaultExchangeRates: [] });
  });

  it("calls updateUser with the computed LAK rate for USD after FCY→LAK save", async () => {
    const tree = renderCreateSheet();

    typeText(tree, "exchange-from-amount", "1");
    typeText(tree, "exchange-to-amount", "22000");

    await pressSubmit(tree);

    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { defaultExchangeRates: [{ currency: "USD", rate: 22000 }] },
    });
  });

  it("writes the updateUser response into the query cache", async () => {
    const updatedUser = {
      id: 1,
      fullName: "Test User",
      defaultExchangeRates: [{ currency: "USD", rate: 22000 }],
    };
    mockUpdateUser.mockResolvedValueOnce(updatedUser);

    const tree = renderCreateSheet();
    typeText(tree, "exchange-from-amount", "1");
    typeText(tree, "exchange-to-amount", "22000");

    await pressSubmit(tree);

    expect(mockSetQueryData).toHaveBeenCalledWith(
      ["current-user"],
      updatedUser,
    );
  });

  it("invalidates the current-user query after updating the profile", async () => {
    const tree = renderCreateSheet();
    typeText(tree, "exchange-from-amount", "1");
    typeText(tree, "exchange-to-amount", "22000");

    await pressSubmit(tree);

    expect(mockInvalidateQueries).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ["current-user"] })
    );
  });

  it("replaces an existing cached rate for the same currency (upsert)", async () => {
    mockCachedUser = {
      defaultExchangeRates: [
        { currency: "USD", rate: 21000 },
        { currency: "THB", rate: 640 },
      ],
    };

    const tree = renderCreateSheet();
    typeText(tree, "exchange-from-amount", "1");
    typeText(tree, "exchange-to-amount", "23500");

    await pressSubmit(tree);

    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: {
        defaultExchangeRates: [
          { currency: "USD", rate: 23500 },
          { currency: "THB", rate: 640 },
        ],
      },
    });
  });

  it("appends a new currency entry when it does not exist in the cached rates", async () => {
    mockCachedUser = {
      defaultExchangeRates: [{ currency: "THB", rate: 640 }],
    };

    const tree = renderCreateSheet();
    typeText(tree, "exchange-from-amount", "2");
    typeText(tree, "exchange-to-amount", "44000");

    await pressSubmit(tree);

    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: {
        defaultExchangeRates: [
          { currency: "THB", rate: 640 },
          { currency: "USD", rate: 22000 },
        ],
      },
    });
  });

  it("still calls onClose even if updateUser throws (best-effort)", async () => {
    mockUpdateUser.mockRejectedValueOnce(new Error("network error"));

    const tree = renderCreateSheet();
    typeText(tree, "exchange-from-amount", "1");
    typeText(tree, "exchange-to-amount", "22000");

    await pressSubmit(tree);

    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });
});

describe("ExchangeLogSheet — sync exchange rate to user profile (LAK→FCY)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
    mockUpdateLog.mockResolvedValue({});
    mockUpdateUser.mockResolvedValue({ id: 1, fullName: "Test User", defaultExchangeRates: [] });
  });

  it("derives and saves 1/rateValue as the LAK rate when pair is LAK→USD (edit mode)", async () => {
    const log: Partial<ExchangeLog> = {
      id: 5,
      exchangeDate: "2026-06-30",
      fromCurrency: "LAK",
      fromAmount: 22000,
      toCurrency: "USD",
      toAmount: 1,
      exchangeRate: 1 / 22000,
      notes: null,
      receiptUrl: null,
    };

    const tree = renderEditSheet(log);

    await pressSubmit(tree);

    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    const callArg = mockUpdateUser.mock.calls[0][0] as {
      data: { defaultExchangeRates: Array<{ currency: string; rate: number }> };
    };
    const usdEntry = callArg.data.defaultExchangeRates.find((r) => r.currency === "USD");
    expect(usdEntry).toBeDefined();
    expect(usdEntry!.rate).toBeCloseTo(22000, 0);
  });
});

describe("ExchangeLogSheet — sync exchange rate to user profile (FCY→FCY)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
    mockUpdateLog.mockResolvedValue({});
    mockUpdateUser.mockResolvedValue({ id: 1, fullName: "Test User", defaultExchangeRates: [] });
  });

  it("does NOT call updateUser when neither currency is LAK (FCY→FCY)", async () => {
    const log: Partial<ExchangeLog> = {
      id: 7,
      exchangeDate: "2026-06-30",
      fromCurrency: "USD",
      fromAmount: 1,
      toCurrency: "THB",
      toAmount: 36.5,
      exchangeRate: 36.5,
      notes: null,
      receiptUrl: null,
    };

    const tree = renderEditSheet(log);

    await pressSubmit(tree);

    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});

describe("ExchangeLogSheet — sync fires on edit mode (update path)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCachedUser = undefined;
    mockUpdateLog.mockResolvedValue({});
    mockUpdateUser.mockResolvedValue({ id: 1, fullName: "Test User", defaultExchangeRates: [] });
  });

  it("calls updateUser after a successful updateLog (edit mode)", async () => {
    const log: Partial<ExchangeLog> = {
      id: 9,
      exchangeDate: "2026-06-30",
      fromCurrency: "USD",
      fromAmount: 1,
      toCurrency: "LAK",
      toAmount: 22000,
      exchangeRate: 22000,
      notes: null,
      receiptUrl: null,
    };

    const tree = renderEditSheet(log);

    await pressSubmit(tree);

    expect(mockUpdateLog).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { defaultExchangeRates: [{ currency: "USD", rate: 22000 }] },
    });
  });

  it("does NOT call updateUser when updateLog fails", async () => {
    mockUpdateLog.mockRejectedValueOnce(new Error("server error"));

    const log: Partial<ExchangeLog> = {
      id: 10,
      exchangeDate: "2026-06-30",
      fromCurrency: "USD",
      fromAmount: 1,
      toCurrency: "LAK",
      toAmount: 22000,
      exchangeRate: 22000,
      notes: null,
      receiptUrl: null,
    };

    const tree = renderEditSheet(log);

    await pressSubmit(tree);

    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});
