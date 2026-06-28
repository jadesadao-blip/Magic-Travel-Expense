/**
 * Unit tests for the in-process trip-reminder fallback scheduler
 * (`startTripReminderScheduler` in `../lib/orphanPurgeScheduler`).
 *
 * This scheduler is a FALLBACK for the primary Replit Scheduled Deployment. If
 * its interval is wrong, never re-arms, or a throw inside the scheduled run
 * tears down the timer, reminders silently stop going out in production. These
 * tests pin down that behaviour:
 *
 *  - Nothing fires while NODE_ENV === "test" / VITEST is set (production guard).
 *  - It runs once shortly after boot (kickoff), then on a daily cadence.
 *  - The cadence is configurable via TRIP_REMINDER_INTERVAL_HOURS, with a 24h
 *    default for unset / invalid / non-positive values.
 *  - A rejection inside the scheduled run neither crashes the process nor stops
 *    future runs — the next interval still fires.
 *  - Calling start twice does not double-arm the timer.
 *
 * Everything is driven with fake timers (no real waiting) and `runTripReminders`
 * is fully stubbed, so no database or email I/O ever happens.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const HOUR_MS = 60 * 60 * 1000;
const KICKOFF_MS = 60_000;

// `runTripReminders` is the only collaborator the scheduler touches. Stub it so
// the test exercises pure scheduling — no DB, no email.
const runTripReminders = vi.hoisted(() => vi.fn());

vi.mock("../lib/tripReminders", () => ({
  runTripReminders,
}));

vi.mock("../lib/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

// The scheduler module also imports these for its OTHER schedulers; stub them so
// importing the module under test never reaches real storage / DB code.
vi.mock("../routes/storage", () => ({ purgeOrphanedUploads: vi.fn() }));
vi.mock("../jobs/cleanupOrphanedFiles", () => ({ cleanupOrphanedFiles: vi.fn() }));
vi.mock("../jobs/cleanupAiJobs", () => ({ cleanupAiJobs: vi.fn() }));

/**
 * Import a FRESH copy of the scheduler module. The module keeps the active timer
 * in module-level state, so each test must reset modules to get a clean handle.
 */
async function freshScheduler() {
  vi.resetModules();
  return import("../lib/orphanPurgeScheduler");
}

describe("startTripReminderScheduler (in-process fallback)", () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedVitest = process.env.VITEST;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    runTripReminders.mockResolvedValue({
      todayStr: "2026-06-28",
      startTripsProcessed: 0,
      endTripsProcessed: 0,
      notificationsCreated: 0,
      emailsSent: 0,
      errors: 0,
    });
    delete process.env.TRIP_REMINDER_INTERVAL_HOURS;
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    // Restore the test-environment guards that other suites rely on.
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    if (savedVitest === undefined) delete process.env.VITEST;
    else process.env.VITEST = savedVitest;
    delete process.env.TRIP_REMINDER_INTERVAL_HOURS;
  });

  /** Drop into the module the production environment guards block on. */
  function enterProductionEnv() {
    process.env.NODE_ENV = "production";
    delete process.env.VITEST;
  }

  it("does NOT schedule anything in the test environment", async () => {
    process.env.NODE_ENV = "test";
    const { startTripReminderScheduler } = await freshScheduler();

    startTripReminderScheduler();

    // Far past both the kickoff and a full day — still nothing should fire.
    await vi.advanceTimersByTimeAsync(48 * HOUR_MS);
    expect(runTripReminders).not.toHaveBeenCalled();
  });

  it("runs once shortly after boot, then once per day", async () => {
    enterProductionEnv();
    const { startTripReminderScheduler } = await freshScheduler();

    startTripReminderScheduler();

    // Nothing before the kickoff delay elapses.
    await vi.advanceTimersByTimeAsync(KICKOFF_MS - 1);
    expect(runTripReminders).not.toHaveBeenCalled();

    // Kickoff fires the first run.
    await vi.advanceTimersByTimeAsync(1);
    expect(runTripReminders).toHaveBeenCalledTimes(1);

    // One full day later → second run via the interval.
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(2);

    // Another day → third run, confirming it re-arms on the daily cadence.
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(3);
  });

  it("honors a custom TRIP_REMINDER_INTERVAL_HOURS cadence", async () => {
    process.env.TRIP_REMINDER_INTERVAL_HOURS = "6";
    enterProductionEnv();
    const { startTripReminderScheduler } = await freshScheduler();

    startTripReminderScheduler();

    // Burn through the kickoff run first.
    await vi.advanceTimersByTimeAsync(KICKOFF_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(1);

    // 6h later the interval fires; 24h would have been wrong.
    await vi.advanceTimersByTimeAsync(6 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(2);
  });

  it("falls back to the 24h default for an invalid interval value", async () => {
    process.env.TRIP_REMINDER_INTERVAL_HOURS = "not-a-number";
    enterProductionEnv();
    const { startTripReminderScheduler } = await freshScheduler();

    startTripReminderScheduler();
    await vi.advanceTimersByTimeAsync(KICKOFF_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(1);

    // Should NOT fire before 24h.
    await vi.advanceTimersByTimeAsync(23 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(1);

    // Fires exactly at the 24h default.
    await vi.advanceTimersByTimeAsync(1 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(2);
  });

  it("survives a throw inside a scheduled run and keeps firing future runs", async () => {
    enterProductionEnv();
    const { startTripReminderScheduler } = await freshScheduler();

    // Kickoff run rejects; the interval runs must continue regardless.
    runTripReminders
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue({
        todayStr: "2026-06-28",
        startTripsProcessed: 0,
        endTripsProcessed: 0,
        notificationsCreated: 0,
        emailsSent: 0,
        errors: 0,
      });

    startTripReminderScheduler();

    // Kickoff fires and rejects internally — must not throw out to the caller.
    await expect(
      vi.advanceTimersByTimeAsync(KICKOFF_MS),
    ).resolves.not.toThrow();
    expect(runTripReminders).toHaveBeenCalledTimes(1);

    // The timer is still armed: the next daily run fires normally.
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(2);

    // And the run after that, proving a single failure didn't kill the loop.
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(3);
  });

  it("does not double-arm when started twice", async () => {
    enterProductionEnv();
    const { startTripReminderScheduler } = await freshScheduler();

    startTripReminderScheduler();
    startTripReminderScheduler();

    // Two kickoff timeouts would mean two runs at boot; a single timer means one.
    await vi.advanceTimersByTimeAsync(KICKOFF_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(1);

    // And a single interval per day, not two.
    await vi.advanceTimersByTimeAsync(24 * HOUR_MS);
    expect(runTripReminders).toHaveBeenCalledTimes(2);
  });
});
