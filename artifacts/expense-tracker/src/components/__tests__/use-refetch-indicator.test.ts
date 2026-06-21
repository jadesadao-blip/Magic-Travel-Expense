/**
 * Unit tests for useRefetchIndicator and useLastRefreshed hooks.
 *
 * useRefetchIndicator:
 *   - Returns false initially
 *   - Returns true after a fetching→idle transition (prevFetching true → false)
 *   - Automatically resets to false after 2000 ms (uses fake timers)
 *   - Does NOT fire on the very first load (isLoading phase) or initial idle state
 *
 * useLastRefreshed:
 *   - secondsAgo stays 0 when dataUpdatedAt is 0
 *   - secondsAgo ticks up correctly each second via setInterval
 *   - Resets counter when dataUpdatedAt changes to a new value
 *
 * Fake timers (vi.useFakeTimers) keep tests synchronous and deterministic.
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useRefetchIndicator,
  useLastRefreshed,
} from "@/hooks/use-refetch-indicator";

// ---------------------------------------------------------------------------
// useRefetchIndicator
// ---------------------------------------------------------------------------

describe("useRefetchIndicator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns false on initial render", () => {
    const { result } = renderHook(() =>
      useRefetchIndicator(false, false),
    );
    expect(result.current).toBe(false);
  });

  it("returns false during initial loading (isLoading=true)", () => {
    const { result } = renderHook(() =>
      useRefetchIndicator(true, true),
    );
    expect(result.current).toBe(false);
  });

  it("returns false on first idle settle (no prior refetch to detect)", () => {
    // First render with isFetching=false, isLoading=false — this is the
    // initial load completing; hasLoadedOnce records it but does NOT fire.
    const { result } = renderHook(() =>
      useRefetchIndicator(false, false),
    );
    expect(result.current).toBe(false);
  });

  it("returns true after fetching→idle transition", () => {
    const { result, rerender } = renderHook(
      ({ fetching, loading }: { fetching: boolean; loading: boolean }) =>
        useRefetchIndicator(fetching, loading),
      { initialProps: { fetching: false, loading: false } },
    );

    // Simulate the initial load settling (hasLoadedOnce becomes true)
    expect(result.current).toBe(false);

    // Now simulate a background refetch starting
    rerender({ fetching: true, loading: false });
    expect(result.current).toBe(false);

    // Refetch completes — this is the fetching→idle transition
    act(() => {
      rerender({ fetching: false, loading: false });
    });
    expect(result.current).toBe(true);
  });

  it("resets to false after 2000 ms", () => {
    const { result, rerender } = renderHook(
      ({ fetching, loading }: { fetching: boolean; loading: boolean }) =>
        useRefetchIndicator(fetching, loading),
      { initialProps: { fetching: false, loading: false } },
    );

    // Trigger a refetch cycle
    rerender({ fetching: true, loading: false });
    act(() => {
      rerender({ fetching: false, loading: false });
    });
    expect(result.current).toBe(true);

    // Advance time by just under 2 s — still true
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(result.current).toBe(true);

    // Advance past the 2 s mark — should clear
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(false);
  });

  it("does not return true when transitioning from loading→idle without a refetch", () => {
    const { result, rerender } = renderHook(
      ({ fetching, loading }: { fetching: boolean; loading: boolean }) =>
        useRefetchIndicator(fetching, loading),
      { initialProps: { fetching: true, loading: true } },
    );

    // Loading completes — not a refetch, just initial load
    act(() => {
      rerender({ fetching: false, loading: false });
    });
    // hasLoadedOnce sets to true but should not fire justRefetched
    expect(result.current).toBe(false);
  });

  it("resets the timer if a second refetch fires before 2 s elapses", () => {
    const { result, rerender } = renderHook(
      ({ fetching, loading }: { fetching: boolean; loading: boolean }) =>
        useRefetchIndicator(fetching, loading),
      { initialProps: { fetching: false, loading: false } },
    );

    // First refetch cycle
    rerender({ fetching: true, loading: false });
    act(() => {
      rerender({ fetching: false, loading: false });
    });
    expect(result.current).toBe(true);

    // Advance 1 s (still within the 2 s window)
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    // Second refetch cycle — should restart the timer
    rerender({ fetching: true, loading: false });
    act(() => {
      rerender({ fetching: false, loading: false });
    });
    expect(result.current).toBe(true);

    // Advance 1.5 s from second refetch (total 2.5 s from first, but only
    // 1.5 s from the reset — still within the new 2 s window)
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current).toBe(true);

    // Cross the new 2 s mark
    act(() => {
      vi.advanceTimersByTime(501);
    });
    expect(result.current).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// useLastRefreshed
// ---------------------------------------------------------------------------

describe("useLastRefreshed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns secondsAgo=0 when dataUpdatedAt is 0", () => {
    const { result } = renderHook(() => useLastRefreshed(false, 0));
    expect(result.current.secondsAgo).toBe(0);
  });

  it("passes through isFetching unchanged", () => {
    const { result: r1 } = renderHook(() => useLastRefreshed(true, 0));
    expect(r1.current.isFetching).toBe(true);

    const { result: r2 } = renderHook(() => useLastRefreshed(false, 0));
    expect(r2.current.isFetching).toBe(false);
  });

  it("returns an initial secondsAgo computed from dataUpdatedAt", () => {
    // Set a fixed now and a dataUpdatedAt 5 s in the past
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);
    const dataUpdatedAt = now - 5_000;

    const { result } = renderHook(() =>
      useLastRefreshed(false, dataUpdatedAt),
    );
    expect(result.current.secondsAgo).toBe(5);
  });

  it("increments secondsAgo by 1 each second", () => {
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);
    const dataUpdatedAt = now - 2_000; // 2 s ago at render time

    const { result } = renderHook(() =>
      useLastRefreshed(false, dataUpdatedAt),
    );

    expect(result.current.secondsAgo).toBe(2);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.secondsAgo).toBe(3);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.secondsAgo).toBe(4);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.secondsAgo).toBe(5);
  });

  it("does not start an interval when dataUpdatedAt is 0", () => {
    const { result } = renderHook(() => useLastRefreshed(false, 0));

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    // Still 0 — no interval was registered
    expect(result.current.secondsAgo).toBe(0);
  });

  it("resets secondsAgo when dataUpdatedAt updates to a newer value", () => {
    const now = 1_700_000_000_000;
    vi.setSystemTime(now);

    const { result, rerender } = renderHook(
      ({ dataUpdatedAt }: { dataUpdatedAt: number }) =>
        useLastRefreshed(false, dataUpdatedAt),
      { initialProps: { dataUpdatedAt: now - 10_000 } },
    );

    expect(result.current.secondsAgo).toBe(10);

    // Advance 3 s
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.secondsAgo).toBe(13);

    // A new fetch completes — dataUpdatedAt advances to "now"
    vi.setSystemTime(now + 3_000);
    act(() => {
      rerender({ dataUpdatedAt: now + 3_000 });
    });

    // The new dataUpdatedAt is exactly now, so secondsAgo should be 0
    expect(result.current.secondsAgo).toBe(0);
  });
});
