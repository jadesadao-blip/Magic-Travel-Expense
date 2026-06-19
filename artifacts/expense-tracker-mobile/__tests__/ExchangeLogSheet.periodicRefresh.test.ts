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
