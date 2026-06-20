/**
 * Component-level tests for the "rates updated" toast in ExchangeLogSheet.
 *
 * These tests render the actual ExchangeLogSheet component using
 * react-test-renderer, mock the network layer (customFetch) to return a
 * controlled live-rate response, then advance fake timers to fire the 60-second
 * interval and verify that the toast animation starts.
 *
 * Why spy on Animated.timing instead of reading the opacity value?
 * The component uses `useNativeDriver: true` which offloads the animation to
 * the native thread. In the JS test environment there is no native thread, so
 * the Animated.Value is never mutated after .start(). Asserting that
 * Animated.timing was called with toValue:1 is therefore the most reliable way
 * to confirm the toast fade-in triggered without relying on native-side effects.
 *
 * Covered
 *   ✓ The rates-updated-toast element is present in the rendered tree
 *   ✓ No toast animation fires on initial load (isIntervalRefresh = false)
 *   ✓ The toast fade-in animation fires after the 60-second interval
 *   ✓ The toast does not fire when the live-rate fetch returns null
 */

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@workspace/api-client-react", () => ({
  customFetch: jest.fn(),
  useCreateExchangeLog: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useUpdateExchangeLog: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useRequestUploadUrl: () => ({ mutateAsync: jest.fn() }),
  useGetStorageObject: () => ({ data: null }),
  getGetStorageObjectQueryKey: () => ["storage-object"],
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
}));

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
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
  }),
}));

jest.mock("@/utils/alert", () => ({
  showAlert: jest.fn(),
}));

jest.mock("@/utils/date", () => ({
  todayString: () => "2026-06-20",
  formatDateInput: (v: string) => v,
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import { Animated } from "react-native";
import { ExchangeLogSheet } from "../components/ExchangeLogSheet";
import * as ApiClient from "@workspace/api-client-react";

// ── helpers ───────────────────────────────────────────────────────────────────

const mockCustomFetch = () => ApiClient.customFetch as jest.Mock;

function renderSheet() {
  return create(
    <ExchangeLogSheet visible={true} tripId={1} onClose={jest.fn()} />
  );
}

/** Flush all pending micro-tasks (resolved promises) */
async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

/**
 * Returns all calls to Animated.timing where toValue === 1 (fade-in).
 * Each call indicates that showRatesUpdatedToast fired.
 */
function fadeInCalls(spy: jest.SpyInstance) {
  return spy.mock.calls.filter(
    ([, config]) => (config as { toValue: number }).toValue === 1
  );
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("ExchangeLogSheet — rates-updated toast (component render)", () => {
  let timingSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    timingSpy = jest.spyOn(Animated, "timing");
    mockCustomFetch().mockResolvedValue({ rate: 19500, fetchedAt: Date.now() });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("renders the rates-updated-toast element in the component tree", () => {
    let tree: ReturnType<typeof create>;
    act(() => {
      tree = renderSheet();
    });

    // The toast element is always in the tree (opacity starts at 0).
    // A synchronous act() is sufficient — no async effects needed.
    const toast = tree!.root.findByProps({ testID: "rates-updated-toast" });
    expect(toast).toBeDefined();
  });

  it("does NOT trigger the toast fade-in on initial load", async () => {
    await act(async () => {
      renderSheet();
      await flushPromises();
    });

    // showRatesUpdatedToast is only called when isIntervalRefresh=true.
    // The initial loadLiveRate call passes false → no fade-in should start.
    expect(fadeInCalls(timingSpy)).toHaveLength(0);
  });

  it("triggers the toast fade-in animation after the 60-second interval fires", async () => {
    await act(async () => {
      renderSheet();
      await flushPromises();
    });

    // Reset so we only count animations that happen after the interval tick.
    timingSpy.mockClear();

    await act(async () => {
      jest.advanceTimersByTime(60_000);
      await flushPromises();
    });

    // The interval callback calls loadLiveRate(from, to, true).
    // With a non-null rate, showRatesUpdatedToast fires, starting a fade-in.
    expect(fadeInCalls(timingSpy)).toHaveLength(1);
    expect(fadeInCalls(timingSpy)[0][1]).toMatchObject({
      toValue: 1,
      duration: 200,
    });
  });

  it("does NOT trigger the toast when the live-rate fetch returns null", async () => {
    // Override the mock to simulate a failed rate fetch
    mockCustomFetch().mockResolvedValue({ rate: null, fetchedAt: null });

    await act(async () => {
      renderSheet();
      await flushPromises();
    });

    timingSpy.mockClear();

    await act(async () => {
      jest.advanceTimersByTime(60_000);
      await flushPromises();
    });

    // rate === null → showRatesUpdatedToast is not called → no fade-in
    expect(fadeInCalls(timingSpy)).toHaveLength(0);
  });
});
