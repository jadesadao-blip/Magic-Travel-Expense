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
  useUpdateCurrentUser: () => ({ mutateAsync: jest.fn() }),
  useRequestUploadUrl: () => ({ mutateAsync: jest.fn() }),
  useGetStorageObject: () => ({ data: null }),
  getGetStorageObjectQueryKey: () => ["storage-object"],
  getListExchangeLogsQueryKey: (id: number) => ["exchange-logs", id],
  getGetCurrentUserQueryKey: () => ["current-user"],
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

/**
 * Tests for the showRatesUpdatedToast debounce / reset path.
 *
 * The component clears the pending 2 s fade-out hold timer and resets the
 * Animated.Value to 0 before starting each new fade-in animation.  Two
 * conditions must hold:
 *
 *   1. clearTimeout is called with the hold-timer ID when a second refresh
 *      fires while the first toast's hold timer is still pending.
 *   2. opacity is set to 0 before the fade-in starts, so no flash appears.
 *
 * Strategy: spy on setInterval to accelerate the 60 s refresh period to 1 s.
 * That way two interval ticks fire within the 2 s hold window, giving us a
 * genuinely pending hold timer when the second showRatesUpdatedToast fires —
 * the same code path that protects against rapid real-world refreshes.
 */
describe("ExchangeLogSheet — showRatesUpdatedToast debounce / reset (component render)", () => {
  let timingSpy: jest.SpyInstance;
  let setValueSpy: jest.SpyInstance;
  let clearTimeoutSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();

    // Replace the 60 s refresh interval with 1 s so two ticks land inside
    // the 2 s hold window, exercising the debounce path with a live timer.
    const fakeSetInterval = global.setInterval.bind(global) as typeof global.setInterval;
    jest.spyOn(global, "setInterval").mockImplementation(
      (fn: TimerHandler, delay?: number, ...args: unknown[]) =>
        fakeSetInterval(fn as Parameters<typeof fakeSetInterval>[0], delay === 60_000 ? 1_000 : delay, ...args)
    );

    timingSpy = jest.spyOn(Animated, "timing");
    setValueSpy = jest.spyOn(Animated.Value.prototype, "setValue");
    clearTimeoutSpy = jest.spyOn(global, "clearTimeout");

    mockCustomFetch().mockResolvedValue({ rate: 19500, fetchedAt: Date.now() });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("calls clearTimeout with the pending hold-timer ID when a second refresh fires before the fade-out starts", async () => {
    // Spy on setTimeout so we can capture the hold-timer ID registered by
    // the first showRatesUpdatedToast call.
    const fakeSetTimeout = global.setTimeout.bind(global) as typeof global.setTimeout;
    const setTimeoutSpy = jest
      .spyOn(global, "setTimeout")
      .mockImplementation((fn: TimerHandler, delay?: number, ...args: unknown[]) =>
        fakeSetTimeout(fn as Parameters<typeof fakeSetTimeout>[0], delay, ...args)
      );

    await act(async () => {
      renderSheet();
      await flushPromises();
    });

    setTimeoutSpy.mockClear();

    // First interval tick (t=1 s) → showRatesUpdatedToast #1
    // The 2 s hold timer is now PENDING (fires at t=3 s).
    await act(async () => {
      jest.advanceTimersByTime(1_000);
      await flushPromises();
    });

    // Capture the hold-timer ID registered by the first toast (2000 ms delay).
    const holdTimerCall = setTimeoutSpy.mock.calls.find(([, delay]) => delay === 2000);
    expect(holdTimerCall).toBeDefined();
    const holdTimerIdx = setTimeoutSpy.mock.calls.indexOf(holdTimerCall!);
    const holdTimerId = setTimeoutSpy.mock.results[holdTimerIdx].value as ReturnType<typeof setTimeout>;

    // Isolate clearTimeout calls so we only see those from showRatesUpdatedToast.
    clearTimeoutSpy.mockClear();

    // Second interval tick (t=2 s) → showRatesUpdatedToast #2.
    // The first hold timer is still PENDING (fires at t=3 s) — clearTimeout
    // must be called with exactly that timer's ID to cancel it.
    await act(async () => {
      jest.advanceTimersByTime(1_000);
      await flushPromises();
    });

    expect(clearTimeoutSpy).toHaveBeenCalledWith(holdTimerId);
  });

  it("resets opacity to 0 before each new fade-in so there is no visible flash", async () => {
    await act(async () => {
      renderSheet();
      await flushPromises();
    });

    setValueSpy.mockClear();
    timingSpy.mockClear();

    // First interval tick → first showRatesUpdatedToast
    await act(async () => {
      jest.advanceTimersByTime(1_000);
      await flushPromises();
    });

    // Second interval tick (hold timer still pending) → second showRatesUpdatedToast
    await act(async () => {
      jest.advanceTimersByTime(1_000);
      await flushPromises();
    });

    // Collect the indices of every setValue(0) and every fade-in timing call.
    const fadeInIndices = timingSpy.mock.calls.reduce<number[]>((acc, call, i) => {
      if ((call[1] as { toValue: number }).toValue === 1) acc.push(i);
      return acc;
    }, []);

    const setValueZeroIndices = setValueSpy.mock.calls.reduce<number[]>((acc, call, i) => {
      if ((call[0] as number) === 0) acc.push(i);
      return acc;
    }, []);

    // Two toasts must have fired two fade-ins and two opacity resets.
    expect(fadeInIndices).toHaveLength(2);
    expect(setValueZeroIndices).toHaveLength(2);

    // For each toast, the opacity reset (setValue 0) must precede its fade-in.
    // mock.invocationCallOrder gives a globally-comparable call sequence number.
    for (let toast = 0; toast < 2; toast++) {
      const resetOrder = setValueSpy.mock.invocationCallOrder[setValueZeroIndices[toast]];
      const fadeInOrder = timingSpy.mock.invocationCallOrder[fadeInIndices[toast]];
      expect(resetOrder).toBeLessThan(fadeInOrder);
    }
  });
});
