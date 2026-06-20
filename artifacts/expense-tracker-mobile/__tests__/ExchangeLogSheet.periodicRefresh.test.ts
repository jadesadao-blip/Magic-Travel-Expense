/**
 * Unit tests for the periodic live-rate refresh logic in ExchangeLogSheet.
 *
 * The component sets up a 60 s setInterval whenever it mounts in create mode
 * (isEditMode = false) so that exchange rates stay fresh during long sessions.
 * The interval must be cleared:
 *   - when the component unmounts (cleanup return value of useEffect)
 *   - when the currency pair changes (React runs cleanup before re-running the effect)
 *
 * These tests replicate the effect body directly rather than rendering the full
 * component (which has many React-Native / Expo / Clerk dependencies), following
 * the same pattern used elsewhere in this test suite.
 *
 * Covered paths
 *   ✓ loadLiveRate is called immediately on setup
 *   ✓ setInterval is registered with a 60 000 ms period
 *   ✓ clearInterval is called with the returned id when cleanup runs
 *   ✓ The interval fires loadLiveRate again after 60 s
 *   ✓ In edit mode the effect returns early — no fetch and no interval
 *   ✓ Changing the currency pair clears the old interval and starts a new one
 *   ✓ showRatesUpdatedToast is called when isIntervalRefresh=true and rate is non-null
 *   ✓ showRatesUpdatedToast is NOT called on initial load (isIntervalRefresh=false)
 *   ✓ showRatesUpdatedToast is NOT called when the fetched rate is null
 *   ✓ Integration: effect wires initial call with false and interval callback with true
 */

describe("ExchangeLogSheet — periodic live-rate refresh", () => {
  let setIntervalSpy: jest.SpyInstance;
  let clearIntervalSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    setIntervalSpy = jest.spyOn(global, "setInterval");
    clearIntervalSpy = jest.spyOn(global, "clearInterval");
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function runEffect(
    loadLiveRate: jest.Mock,
    from: string,
    to: string,
    isEditMode: boolean
  ): (() => void) | undefined {
    if (isEditMode) return undefined;

    loadLiveRate(from, to);

    const intervalId = setInterval(() => {
      loadLiveRate(from, to);
    }, 60_000);

    return () => clearInterval(intervalId);
  }

  it("calls loadLiveRate immediately when the effect runs", () => {
    const loadLiveRate = jest.fn();
    runEffect(loadLiveRate, "USD", "LAK", false);

    expect(loadLiveRate).toHaveBeenCalledTimes(1);
    expect(loadLiveRate).toHaveBeenCalledWith("USD", "LAK");
  });

  it("registers a setInterval with a 60 000 ms period", () => {
    const loadLiveRate = jest.fn();
    runEffect(loadLiveRate, "USD", "LAK", false);

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60_000);
  });

  it("calls loadLiveRate again when 60 s elapses", () => {
    const loadLiveRate = jest.fn();
    runEffect(loadLiveRate, "USD", "LAK", false);

    jest.advanceTimersByTime(60_000);

    expect(loadLiveRate).toHaveBeenCalledTimes(2);
    expect(loadLiveRate).toHaveBeenNthCalledWith(2, "USD", "LAK");
  });

  it("calls loadLiveRate on each subsequent 60 s tick", () => {
    const loadLiveRate = jest.fn();
    runEffect(loadLiveRate, "THB", "LAK", false);

    jest.advanceTimersByTime(180_000);

    expect(loadLiveRate).toHaveBeenCalledTimes(4);
  });

  it("clears the interval when the cleanup function runs", () => {
    const loadLiveRate = jest.fn();
    const cleanup = runEffect(loadLiveRate, "USD", "LAK", false);

    const registeredId = (setIntervalSpy.mock.results[0] as { value: ReturnType<typeof setInterval> }).value;

    cleanup!();

    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    expect(clearIntervalSpy).toHaveBeenCalledWith(registeredId);
  });

  it("does NOT fire loadLiveRate after cleanup", () => {
    const loadLiveRate = jest.fn();
    const cleanup = runEffect(loadLiveRate, "USD", "LAK", false);

    cleanup!();
    jest.advanceTimersByTime(120_000);

    expect(loadLiveRate).toHaveBeenCalledTimes(1);
  });

  it("does not call loadLiveRate or setInterval in edit mode", () => {
    const loadLiveRate = jest.fn();
    const cleanup = runEffect(loadLiveRate, "USD", "LAK", true);

    expect(cleanup).toBeUndefined();
    expect(loadLiveRate).not.toHaveBeenCalled();
    expect(setIntervalSpy).not.toHaveBeenCalled();
  });

  it("clears the old interval and starts a new one when the currency pair changes", () => {
    const loadLiveRate = jest.fn();

    const cleanup1 = runEffect(loadLiveRate, "USD", "LAK", false);
    const firstId = (setIntervalSpy.mock.results[0] as { value: ReturnType<typeof setInterval> }).value;

    cleanup1!();

    const cleanup2 = runEffect(loadLiveRate, "THB", "LAK", false);
    const secondId = (setIntervalSpy.mock.results[1] as { value: ReturnType<typeof setInterval> }).value;

    expect(clearIntervalSpy).toHaveBeenCalledWith(firstId);
    expect(secondId).not.toBe(firstId);
    expect(loadLiveRate).toHaveBeenCalledWith("THB", "LAK");

    cleanup2!();
  });
});

/**
 * Tests for the "rates updated" toast that appears after an interval-triggered
 * live-rate refresh but NOT on the initial load.
 *
 * The component's loadLiveRate function accepts an `isIntervalRefresh` flag.
 * When true AND the fetch returns a non-null rate, it calls showRatesUpdatedToast.
 * The effect body wires this correctly:
 *   - initial call:           loadLiveRate(from, to, false)  → no toast
 *   - setInterval callback:   loadLiveRate(from, to, true)   → toast
 *
 * These tests replicate the loadLiveRate logic and the effect body directly,
 * following the same no-component-render pattern used in the suite above.
 */
describe("ExchangeLogSheet — rates-updated toast", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /**
   * Replicates the core conditional inside loadLiveRate that decides whether to
   * call showRatesUpdatedToast.
   *
   *   if (result.rate !== null) {
   *     setRateLastUpdated(new Date());
   *     setSecondsAgo(0);
   *     if (isIntervalRefresh) {
   *       showRatesUpdatedToast();
   *     }
   *   }
   */
  function runLoadLiveRate(opts: {
    rate: number | null;
    isIntervalRefresh: boolean;
    showRatesUpdatedToast: jest.Mock;
  }) {
    const { rate, isIntervalRefresh, showRatesUpdatedToast } = opts;
    if (rate !== null) {
      if (isIntervalRefresh) {
        showRatesUpdatedToast();
      }
    }
  }

  /**
   * Replicates the effect body that wires the initial call and the interval
   * callback with the correct isIntervalRefresh values.
   *
   *   loadLiveRate(from, to, false);   ← initial
   *   const id = setInterval(() => {
   *     loadLiveRate(from, to, true);  ← interval
   *   }, 60_000);
   *   return () => clearInterval(id);
   */
  function runEffectWithFlag(
    loadLiveRate: jest.Mock,
    from: string,
    to: string,
    isEditMode: boolean
  ): (() => void) | undefined {
    if (isEditMode) return undefined;

    loadLiveRate(from, to, false);

    const intervalId = setInterval(() => {
      loadLiveRate(from, to, true);
    }, 60_000);

    return () => clearInterval(intervalId);
  }

  it("calls showRatesUpdatedToast when isIntervalRefresh is true and rate is non-null", () => {
    const showRatesUpdatedToast = jest.fn();
    runLoadLiveRate({ rate: 19500, isIntervalRefresh: true, showRatesUpdatedToast });
    expect(showRatesUpdatedToast).toHaveBeenCalledTimes(1);
  });

  it("does NOT call showRatesUpdatedToast on initial load (isIntervalRefresh = false)", () => {
    const showRatesUpdatedToast = jest.fn();
    runLoadLiveRate({ rate: 19500, isIntervalRefresh: false, showRatesUpdatedToast });
    expect(showRatesUpdatedToast).not.toHaveBeenCalled();
  });

  it("does NOT call showRatesUpdatedToast when the fetched rate is null, even if isIntervalRefresh is true", () => {
    const showRatesUpdatedToast = jest.fn();
    runLoadLiveRate({ rate: null, isIntervalRefresh: true, showRatesUpdatedToast });
    expect(showRatesUpdatedToast).not.toHaveBeenCalled();
  });

  it("effect passes isIntervalRefresh=false to the initial loadLiveRate call", () => {
    const loadLiveRate = jest.fn();
    const cleanup = runEffectWithFlag(loadLiveRate, "USD", "LAK", false);

    expect(loadLiveRate).toHaveBeenCalledTimes(1);
    expect(loadLiveRate).toHaveBeenCalledWith("USD", "LAK", false);

    cleanup!();
  });

  it("effect passes isIntervalRefresh=true when the interval fires", () => {
    const loadLiveRate = jest.fn();
    const cleanup = runEffectWithFlag(loadLiveRate, "USD", "LAK", false);

    jest.advanceTimersByTime(60_000);

    expect(loadLiveRate).toHaveBeenCalledTimes(2);
    expect(loadLiveRate).toHaveBeenNthCalledWith(2, "USD", "LAK", true);

    cleanup!();
  });

  it("toast fires on every subsequent interval tick, not just the first", () => {
    const showRatesUpdatedToast = jest.fn();

    for (let tick = 0; tick < 3; tick++) {
      runLoadLiveRate({ rate: 19500, isIntervalRefresh: true, showRatesUpdatedToast });
    }

    expect(showRatesUpdatedToast).toHaveBeenCalledTimes(3);
  });

  it("initial load followed by two interval ticks: only the two ticks trigger the toast", () => {
    const showRatesUpdatedToast = jest.fn();
    const loadLiveRate = jest.fn((_, __, isIntervalRefresh: boolean) => {
      runLoadLiveRate({ rate: 19500, isIntervalRefresh, showRatesUpdatedToast });
    });

    const cleanup = runEffectWithFlag(loadLiveRate, "USD", "LAK", false);

    expect(showRatesUpdatedToast).not.toHaveBeenCalled();

    jest.advanceTimersByTime(60_000);
    expect(showRatesUpdatedToast).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(60_000);
    expect(showRatesUpdatedToast).toHaveBeenCalledTimes(2);

    cleanup!();
  });
});

/**
 * Tests for the toast-timer cleanup on component unmount.
 *
 * showRatesUpdatedToast stores the 2 s hold-timer in toastTimerRef.current.
 * A separate useEffect (empty-deps) returns a cleanup that calls
 * clearTimeout(toastTimerRef.current) so the fade-out animation is cancelled
 * when the sheet unmounts while the timer is still pending.
 *
 * Covered paths
 *   ✓ clearTimeout is called with the active timer id when cleanup runs
 *   ✓ The fade-out callback does NOT fire after cleanup
 *   ✓ clearTimeout is called even if unmount happens immediately after showRatesUpdatedToast
 *   ✓ calling cleanup when no timer is active (null ref) is a safe no-op
 */
describe("ExchangeLogSheet — toast timer cleanup on unmount", () => {
  let setTimeoutSpy: jest.SpyInstance;
  let clearTimeoutSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    setTimeoutSpy = jest.spyOn(global, "setTimeout");
    clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /**
   * Replicates the setTimeout portion of showRatesUpdatedToast.
   * Returns the timer id stored in toastTimerRef.current and a mutable ref
   * so the cleanup helper can read and clear it.
   */
  function runShowRatesUpdatedToast(
    fadeOutCallback: jest.Mock,
    toastTimerRef: { current: ReturnType<typeof setTimeout> | null }
  ): void {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      fadeOutCallback();
    }, 2000);
  }

  /**
   * Replicates the unmount cleanup returned by the empty-deps useEffect:
   *   useEffect(() => {
   *     return () => {
   *       if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
   *     };
   *   }, []);
   */
  function runUnmountCleanup(
    toastTimerRef: { current: ReturnType<typeof setTimeout> | null }
  ): void {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
  }

  it("calls clearTimeout with the active timer id when the component unmounts", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    const registeredId = (setTimeoutSpy.mock.results[0] as { value: ReturnType<typeof setTimeout> }).value;

    runUnmountCleanup(toastTimerRef);

    expect(clearTimeoutSpy).toHaveBeenCalledWith(registeredId);
  });

  it("does NOT fire the fade-out callback after the component unmounts", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);
    runUnmountCleanup(toastTimerRef);

    jest.advanceTimersByTime(2000);

    expect(fadeOutCallback).not.toHaveBeenCalled();
  });

  it("calls clearTimeout immediately when unmount happens right after showRatesUpdatedToast", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);
    runUnmountCleanup(toastTimerRef);

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(fadeOutCallback).not.toHaveBeenCalled();
  });

  it("is a safe no-op when cleanup runs but no toast timer is active", () => {
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    expect(() => runUnmountCleanup(toastTimerRef)).not.toThrow();
    expect(clearTimeoutSpy).not.toHaveBeenCalled();
  });
});

/**
 * Tests for the rapid re-trigger (debounce) path inside showRatesUpdatedToast.
 *
 * When a second interval tick fires while the toast is still fading in,
 * showRatesUpdatedToast clears the first 2 s hold-timer and starts a new one.
 * This prevents the fade-out from firing mid-animation and ensures only one
 * fade-out ultimately executes — after the second 2 s window completes.
 *
 * Covered paths
 *   ✓ The first setTimeout is cleared when a second call arrives 500 ms later
 *   ✓ Only one fade-out fires (triggered by the second timer, not the first)
 *   ✓ The fade-out fires after the full 2 s from the second call, not the first
 *   ✓ Three rapid calls leave exactly one pending timer and one eventual fade-out
 */
describe("ExchangeLogSheet — showRatesUpdatedToast rapid re-trigger debounce", () => {
  let setTimeoutSpy: jest.SpyInstance;
  let clearTimeoutSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    setTimeoutSpy = jest.spyOn(global, "setTimeout");
    clearTimeoutSpy = jest.spyOn(global, "clearTimeout");
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /**
   * Replicates the setTimeout / clearTimeout portion of showRatesUpdatedToast
   * (the animation calls are omitted — they are not under test here).
   *
   *   if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
   *   toastTimerRef.current = setTimeout(() => { fadeOutCallback(); }, 2000);
   */
  function runShowRatesUpdatedToast(
    fadeOutCallback: jest.Mock,
    toastTimerRef: { current: ReturnType<typeof setTimeout> | null }
  ): void {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      fadeOutCallback();
    }, 2000);
  }

  it("clears the first timer when the toast is re-triggered 500 ms later", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);
    const firstId = (setTimeoutSpy.mock.results[0] as { value: ReturnType<typeof setTimeout> }).value;

    jest.advanceTimersByTime(500);

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(clearTimeoutSpy).toHaveBeenCalledWith(firstId);
  });

  it("fires only one fade-out — from the second timer, not the first", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    jest.advanceTimersByTime(500);

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    jest.advanceTimersByTime(2000);

    expect(fadeOutCallback).toHaveBeenCalledTimes(1);
  });

  it("does NOT fire the fade-out at the original 2 s mark — only after the second full 2 s", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    jest.advanceTimersByTime(500);

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    jest.advanceTimersByTime(1500);
    expect(fadeOutCallback).not.toHaveBeenCalled();

    jest.advanceTimersByTime(500);
    expect(fadeOutCallback).toHaveBeenCalledTimes(1);
  });

  it("three rapid calls leave exactly one pending timer and one eventual fade-out", () => {
    const fadeOutCallback = jest.fn();
    const toastTimerRef: { current: ReturnType<typeof setTimeout> | null } = { current: null };

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);
    jest.advanceTimersByTime(200);

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);
    jest.advanceTimersByTime(200);

    runShowRatesUpdatedToast(fadeOutCallback, toastTimerRef);

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(2000);
    expect(fadeOutCallback).toHaveBeenCalledTimes(1);
  });
});

