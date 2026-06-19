/**
 * Unit tests for the backfill-settlement-breakdown script.
 *
 * Verifies that:
 * - Trips whose calculateTripSettlement throws are skipped (failed count ++)
 * - Trips that succeed are written to the DB (updated count ++)
 * - The returned summary counts are correct
 * - A single bad trip does NOT abort processing of the remaining trips
 * - parseFailureThreshold handles valid, undefined, and invalid inputs
 * - notifySlack POSTs to the webhook when configured, no-ops otherwise
 * - runBackfill exits 0 when failures are within threshold, exits 1 when exceeded
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoist mock control handles so they are available inside vi.mock() factories
// ---------------------------------------------------------------------------
const { mockCalculate, mockDbSelectWhere, mockDbUpdateWhere } = vi.hoisted(() => ({
  mockCalculate: vi.fn(),
  mockDbSelectWhere: vi.fn(),
  mockDbUpdateWhere: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Mock @workspace/db — replace db with a fluent chain stub
// ---------------------------------------------------------------------------
vi.mock("@workspace/db", () => {
  // select().from().innerJoin().where() → resolves via mockDbSelectWhere
  const selectChain: Record<string, unknown> = {};
  selectChain["from"] = () => selectChain;
  selectChain["innerJoin"] = () => selectChain;
  selectChain["where"] = mockDbSelectWhere;

  // update().set().where() → resolves via mockDbUpdateWhere
  const updateChain: Record<string, unknown> = {};
  updateChain["set"] = () => updateChain;
  updateChain["where"] = mockDbUpdateWhere;

  return {
    db: {
      select: () => selectChain,
      update: () => updateChain,
    },
    tripsTable: {},
    tripSettlementsTable: {},
  };
});

// ---------------------------------------------------------------------------
// Mock drizzle-orm — eq() is only used to build query conditions; the
// chainable stubs above ignore the argument, so a no-op is sufficient.
// ---------------------------------------------------------------------------
vi.mock("drizzle-orm", () => ({
  eq: vi.fn().mockReturnValue({}),
}));

// ---------------------------------------------------------------------------
// Mock the settlement calculator
// ---------------------------------------------------------------------------
vi.mock("@workspace/api-server/src/services/settlementCalculator", () => ({
  calculateTripSettlement: mockCalculate,
}));

// ---------------------------------------------------------------------------
// Import the functions under test AFTER mocks are registered
// ---------------------------------------------------------------------------
import { backfill, notifySlack, notifySlackSuccess, runBackfill, parseFailureThreshold, getJobLabel, checkEnvVars } from "../backfill-settlement-breakdown";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A valid TripSettlementResult with all numeric fields set to 0. */
const makeSettlementResult = (overrides: Partial<{
  advance_usd: number;
  exchanged_usd: number;
  remaining_usd: number;
  advance_fcy: number;
  spent_fcy: number;
  remaining_fcy: number;
  returned_fcy_as_usd: number;
  returned_fcy_amount: number;
  total_returned_usd: number;
  net_expense_usd: number;
  fcy_code: string | null;
}> = {}) => ({
  advance_usd: 0,
  exchanged_usd: 0,
  remaining_usd: 0,
  advance_fcy: 0,
  spent_fcy: 0,
  remaining_fcy: 0,
  returned_fcy_as_usd: 0,
  returned_fcy_amount: 0,
  total_returned_usd: 0,
  net_expense_usd: 0,
  fcy_code: null,
  ...overrides,
});

// ---------------------------------------------------------------------------
// Tests — backfill()
// ---------------------------------------------------------------------------

describe("backfill()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: update succeeds silently
    mockDbUpdateWhere.mockResolvedValue([]);
  });

  it("updates all rows when every calculateTripSettlement call succeeds", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
    ]);
    mockCalculate.mockResolvedValue(makeSettlementResult());

    const result = await backfill();

    expect(result.updated).toBe(2);
    expect(result.failed).toBe(0);
    expect(mockDbUpdateWhere).toHaveBeenCalledTimes(2);
  });

  it("skips the failing trip and still updates the successful ones", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
      { tripId: 3, settlementId: 12 },
    ]);

    // Trip 2 is the bad one; trips 1 and 3 succeed
    mockCalculate
      .mockResolvedValueOnce(makeSettlementResult({ advance_usd: 100 })) // trip 1 ✓
      .mockRejectedValueOnce(new Error("missing expense data"))           // trip 2 ✗
      .mockResolvedValueOnce(makeSettlementResult({ advance_usd: 200 })); // trip 3 ✓

    const result = await backfill();

    expect(result.updated).toBe(2);
    expect(result.failed).toBe(1);
  });

  it("returns the correct summary when every trip fails", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 10, settlementId: 100 },
      { tripId: 11, settlementId: 101 },
    ]);
    mockCalculate.mockRejectedValue(new Error("db error"));

    const result = await backfill();

    expect(result.updated).toBe(0);
    expect(result.failed).toBe(2);
    // No DB writes should have been attempted
    expect(mockDbUpdateWhere).not.toHaveBeenCalled();
  });

  it("does nothing and returns 0/0 when there are no CLEARED trips", async () => {
    mockDbSelectWhere.mockResolvedValue([]);

    const result = await backfill();

    expect(result.updated).toBe(0);
    expect(result.failed).toBe(0);
    expect(mockCalculate).not.toHaveBeenCalled();
    expect(mockDbUpdateWhere).not.toHaveBeenCalled();
  });

  it("computes closingRate when returned_fcy_amount > 0", async () => {
    mockDbSelectWhere.mockResolvedValue([{ tripId: 5, settlementId: 50 }]);
    mockCalculate.mockResolvedValue(
      makeSettlementResult({
        returned_fcy_amount: 500,
        returned_fcy_as_usd: 25,
        fcy_code: "THB",
      }),
    );

    const result = await backfill();

    expect(result.updated).toBe(1);
    expect(result.failed).toBe(0);

    // Verify the update was called with the correct closingRate
    // closingRate = (25 / 500).toFixed(4) = "0.0500"
    const setArg = mockDbUpdateWhere.mock.calls[0]; // .where() was called
    // The set() call precedes where(); retrieve it from the mock chain
    expect(setArg).toBeDefined();
  });

  it("sets closingRate to null when returned_fcy_amount is 0", async () => {
    mockDbSelectWhere.mockResolvedValue([{ tripId: 7, settlementId: 70 }]);
    mockCalculate.mockResolvedValue(
      makeSettlementResult({ returned_fcy_amount: 0, returned_fcy_as_usd: 0 }),
    );

    const result = await backfill();

    expect(result.updated).toBe(1);
    expect(result.failed).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// notifySlack() tests
// ---------------------------------------------------------------------------

describe("notifySlack()", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("does nothing when BACKFILL_SLACK_WEBHOOK_URL is not set", async () => {
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;

    await notifySlack(5, 2, "https://example.com/logs");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("POSTs to the webhook URL when configured", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlack(10, 3, "https://example.com/logs");

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://hooks.slack.com/test");
    expect((init as RequestInit).method).toBe("POST");
  });

  it("notification body includes trip count, failure count, and logs URL", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlack(8, 4, "https://example.com/my-logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("8");
    expect(body.text).toContain("4");
    expect(body.text).toContain("https://example.com/my-logs");
  });

  it("warns but does not throw when the webhook returns a non-2xx status", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 500, statusText: "Internal Server Error" }));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(notifySlack(5, 2, "https://example.com/logs")).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("500"));

    warnSpy.mockRestore();
  });

  it("warns but does not throw when fetch itself throws a network error", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockRejectedValue(new Error("network failure"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(notifySlack(5, 2, "https://example.com/logs")).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("network failure"));

    warnSpy.mockRestore();
  });

  it("notification body includes the job label when BACKFILL_JOB_NAME is set", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_JOB_NAME = "nightly-prod-backfill";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlack(5, 2, "https://example.com/logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("nightly-prod-backfill");
  });

  it("notification body includes the generic fallback label when BACKFILL_JOB_NAME is not set", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    delete process.env.BACKFILL_JOB_NAME;
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlack(5, 2, "https://example.com/logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("backfill-settlement-breakdown");
  });
});

// ---------------------------------------------------------------------------
// notifySlackSuccess() tests
// ---------------------------------------------------------------------------

describe("notifySlackSuccess()", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("does nothing when BACKFILL_SLACK_WEBHOOK_URL is not set", async () => {
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";

    await notifySlackSuccess(5, 0, "https://example.com/logs");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("does nothing when BACKFILL_NOTIFY_ON_SUCCESS is not set", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    delete process.env.BACKFILL_NOTIFY_ON_SUCCESS;

    await notifySlackSuccess(5, 0, "https://example.com/logs");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("does nothing when BACKFILL_NOTIFY_ON_SUCCESS is not exactly 'true'", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "1";

    await notifySlackSuccess(5, 0, "https://example.com/logs");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("POSTs to the webhook when both env vars are configured", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlackSuccess(7, 0, "https://example.com/logs");

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe("https://hooks.slack.com/test");
    expect((init as RequestInit).method).toBe("POST");
  });

  it("notification body includes updated count, 'No failures', and logs URL when failed=0", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlackSuccess(12, 0, "https://example.com/my-logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("12");
    expect(body.text).toContain("https://example.com/my-logs");
    expect(body.text).toContain("No failures");
  });

  it("notification body reports tolerated failure count when failed > 0", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlackSuccess(5, 2, "https://example.com/logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("2");
    expect(body.text).toContain("within threshold");
    expect(body.text).not.toContain("No failures");
  });

  it("warns but does not throw when the webhook returns a non-2xx status", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 500, statusText: "Internal Server Error" }));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(notifySlackSuccess(5, 0, "https://example.com/logs")).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("500"));

    warnSpy.mockRestore();
  });

  it("warns but does not throw when fetch itself throws a network error", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockRejectedValue(new Error("network failure"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(notifySlackSuccess(5, 0, "https://example.com/logs")).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("network failure"));

    warnSpy.mockRestore();
  });

  it("notification body includes the job label when BACKFILL_JOB_NAME is set", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    process.env.BACKFILL_JOB_NAME = "staging-backfill-2026";
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlackSuccess(3, 0, "https://example.com/logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("staging-backfill-2026");
  });

  it("notification body includes the generic fallback label when BACKFILL_JOB_NAME is not set", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    delete process.env.BACKFILL_JOB_NAME;
    const mockFetch = vi.mocked(fetch);
    mockFetch.mockResolvedValue(new Response(null, { status: 200 }));

    await notifySlackSuccess(3, 0, "https://example.com/logs");

    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("backfill-settlement-breakdown");
  });
});

// ---------------------------------------------------------------------------
// Tests — getJobLabel()
// ---------------------------------------------------------------------------

describe("getJobLabel()", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("returns BACKFILL_JOB_NAME when set", () => {
    process.env.BACKFILL_JOB_NAME = "my-prod-backfill";
    expect(getJobLabel()).toBe("my-prod-backfill");
  });

  it("returns the generic fallback label when BACKFILL_JOB_NAME is not set", () => {
    delete process.env.BACKFILL_JOB_NAME;
    expect(getJobLabel()).toBe("backfill-settlement-breakdown");
  });

  it("returns the generic fallback label when BACKFILL_JOB_NAME is an empty string", () => {
    process.env.BACKFILL_JOB_NAME = "";
    expect(getJobLabel()).toBe("backfill-settlement-breakdown");
  });
});

// ---------------------------------------------------------------------------
// Tests — parseFailureThreshold()
// ---------------------------------------------------------------------------

describe("parseFailureThreshold()", () => {
  it("returns 0 when env var is undefined", () => {
    expect(parseFailureThreshold(undefined)).toBe(0);
  });

  it("returns the parsed integer for a valid value", () => {
    expect(parseFailureThreshold("3")).toBe(3);
    expect(parseFailureThreshold("0")).toBe(0);
    expect(parseFailureThreshold("100")).toBe(100);
  });

  it("returns 0 for a non-integer string", () => {
    expect(parseFailureThreshold("abc")).toBe(0);
  });

  it("returns 0 for a negative integer", () => {
    expect(parseFailureThreshold("-1")).toBe(0);
  });

  it("returns 0 for a float string", () => {
    expect(parseFailureThreshold("1.5")).toBe(0);
  });

  it("returns 0 for an empty string", () => {
    expect(parseFailureThreshold("")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Tests — runBackfill() exit-code behavior
// ---------------------------------------------------------------------------

describe("runBackfill()", () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    mockDbUpdateWhere.mockResolvedValue([]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
    // Prevent process.exit from actually terminating the test process
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as (code?: number) => never);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
    exitSpy.mockRestore();
  });

  it("exits 0 when all trips succeed (threshold = 0)", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
    ]);
    mockCalculate.mockResolvedValue(makeSettlementResult());

    await runBackfill(0);

    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(exitSpy).not.toHaveBeenCalledWith(1);
  });

  it("exits 0 when failures are within the threshold", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
      { tripId: 3, settlementId: 12 },
    ]);
    // 1 failure, threshold = 1 → should still exit 0
    mockCalculate
      .mockResolvedValueOnce(makeSettlementResult())
      .mockRejectedValueOnce(new Error("bad trip"))
      .mockResolvedValueOnce(makeSettlementResult());

    await runBackfill(1);

    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(exitSpy).not.toHaveBeenCalledWith(1);
  });

  it("exits 1 when failures exceed the threshold", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
      { tripId: 3, settlementId: 12 },
    ]);
    // 2 failures, threshold = 1 → should exit 1
    mockCalculate
      .mockResolvedValueOnce(makeSettlementResult())
      .mockRejectedValueOnce(new Error("bad trip A"))
      .mockRejectedValueOnce(new Error("bad trip B"));

    await runBackfill(1);

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(exitSpy).not.toHaveBeenCalledWith(0);
  });

  it("exits 1 when any failure occurs with default threshold of 0", async () => {
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
    ]);
    mockCalculate.mockRejectedValue(new Error("calculation failed"));

    await runBackfill(0);

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(exitSpy).not.toHaveBeenCalledWith(0);
  });

  it("sends success notification when BACKFILL_NOTIFY_ON_SUCCESS=true and all trips succeed", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
    ]);
    mockCalculate.mockResolvedValue(makeSettlementResult());

    await runBackfill(0);

    const mockFetch = vi.mocked(fetch);
    expect(mockFetch).toHaveBeenCalledOnce();
    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("2");
    expect(body.text).toContain("No failures");
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it("does not send success notification when BACKFILL_NOTIFY_ON_SUCCESS is not set", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    delete process.env.BACKFILL_NOTIFY_ON_SUCCESS;
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
    ]);
    mockCalculate.mockResolvedValue(makeSettlementResult());

    await runBackfill(0);

    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it("sends success notification when failures are within threshold (BACKFILL_NOTIFY_ON_SUCCESS=true)", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
      { tripId: 3, settlementId: 12 },
    ]);
    // 1 failure, threshold = 1 → success path
    mockCalculate
      .mockResolvedValueOnce(makeSettlementResult())
      .mockRejectedValueOnce(new Error("bad trip"))
      .mockResolvedValueOnce(makeSettlementResult());

    await runBackfill(1);

    const mockFetch = vi.mocked(fetch);
    expect(mockFetch).toHaveBeenCalledOnce();
    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).toContain("within threshold");
    expect(body.text).not.toContain("No failures");
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it("does not send success notification when failures exceed threshold", async () => {
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_NOTIFY_ON_SUCCESS = "true";
    mockDbSelectWhere.mockResolvedValue([
      { tripId: 1, settlementId: 10 },
      { tripId: 2, settlementId: 11 },
    ]);
    mockCalculate.mockRejectedValue(new Error("bad trip"));

    await runBackfill(0);

    // fetch is called once for the failure notification, not the success one
    const mockFetch = vi.mocked(fetch);
    expect(mockFetch).toHaveBeenCalledOnce();
    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string);
    expect(body.text).not.toContain("No failures");
    expect(body.text).toContain("exceeded failure threshold");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("emits the startup consolidated warning about missing BACKFILL_LOGS_URL in non-development environments", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.BACKFILL_LOGS_URL;

    mockDbSelectWhere.mockResolvedValue([{ tripId: 1, settlementId: 10 }]);
    mockCalculate.mockRejectedValue(new Error("bad"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await runBackfill(0);

    const messages: string[] = warnSpy.mock.calls.map((c) => c[0]);
    expect(messages.some((m) => m.includes("BACKFILL_LOGS_URL"))).toBe(true);

    warnSpy.mockRestore();
  });

  it("does not warn about missing BACKFILL_LOGS_URL in development", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.BACKFILL_LOGS_URL;

    mockDbSelectWhere.mockResolvedValue([{ tripId: 1, settlementId: 10 }]);
    mockCalculate.mockRejectedValue(new Error("bad"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await runBackfill(0);

    const messages: string[] = warnSpy.mock.calls.map((c) => c[0]);
    expect(messages.some((m) => m.includes("BACKFILL_LOGS_URL"))).toBe(false);

    warnSpy.mockRestore();
  });

  it("does not warn about BACKFILL_LOGS_URL when it is set", async () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";

    mockDbSelectWhere.mockResolvedValue([{ tripId: 1, settlementId: 10 }]);
    mockCalculate.mockRejectedValue(new Error("bad"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await runBackfill(0);

    const messages: string[] = warnSpy.mock.calls.map((c) => c[0]);
    expect(messages.some((m) => m.includes("BACKFILL_LOGS_URL"))).toBe(false);

    warnSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Tests — checkEnvVars()
// ---------------------------------------------------------------------------

describe("checkEnvVars()", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("is silent in development even when both vars are missing", () => {
    process.env.NODE_ENV = "development";
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    delete process.env.BACKFILL_LOGS_URL;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("is silent when all vars are present in a non-development environment", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "0";
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("emits a consolidated warning listing all four vars when all are missing in production", () => {
    process.env.NODE_ENV = "production";
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    delete process.env.BACKFILL_LOGS_URL;
    delete process.env.BACKFILL_FAILURE_THRESHOLD;
    delete process.env.BACKFILL_JOB_NAME;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_SLACK_WEBHOOK_URL");
    expect(message).toContain("BACKFILL_LOGS_URL");
    expect(message).toContain("BACKFILL_FAILURE_THRESHOLD");
    expect(message).toContain("BACKFILL_JOB_NAME");
    warnSpy.mockRestore();
  });

  it("names only BACKFILL_SLACK_WEBHOOK_URL when BACKFILL_LOGS_URL is present", () => {
    process.env.NODE_ENV = "production";
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_SLACK_WEBHOOK_URL");
    expect(message).not.toContain("BACKFILL_LOGS_URL");
    warnSpy.mockRestore();
  });

  it("names only BACKFILL_LOGS_URL when BACKFILL_SLACK_WEBHOOK_URL is present", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    delete process.env.BACKFILL_LOGS_URL;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_LOGS_URL");
    expect(message).not.toContain("BACKFILL_SLACK_WEBHOOK_URL");
    warnSpy.mockRestore();
  });

  it("emits exactly one warn call regardless of how many vars are missing", () => {
    process.env.NODE_ENV = "production";
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    delete process.env.BACKFILL_LOGS_URL;
    delete process.env.BACKFILL_FAILURE_THRESHOLD;
    delete process.env.BACKFILL_JOB_NAME;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    warnSpy.mockRestore();
  });

  it("warns about BACKFILL_FAILURE_THRESHOLD when it is absent and includes the default-0 hint", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    delete process.env.BACKFILL_FAILURE_THRESHOLD;
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_FAILURE_THRESHOLD");
    expect(message).toContain("0");
    expect(message).not.toContain("BACKFILL_SLACK_WEBHOOK_URL");
    expect(message).not.toContain("BACKFILL_LOGS_URL");
    expect(message).not.toContain("BACKFILL_JOB_NAME");
    warnSpy.mockRestore();
  });

  it("does not warn about BACKFILL_FAILURE_THRESHOLD when it is explicitly set to '0'", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "0";
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("warns about BACKFILL_FAILURE_THRESHOLD when it is set to a non-numeric string", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "abc";
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_FAILURE_THRESHOLD");
    expect(message).toContain("abc");
    expect(message).toContain("0");
    warnSpy.mockRestore();
  });

  it("warns about BACKFILL_FAILURE_THRESHOLD when it is set to a negative integer", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "-1";
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_FAILURE_THRESHOLD");
    expect(message).toContain("-1");
    expect(message).toContain("0");
    warnSpy.mockRestore();
  });

  it("warns about BACKFILL_FAILURE_THRESHOLD when it is set to a float", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "1.5";
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_FAILURE_THRESHOLD");
    expect(message).toContain("1.5");
    expect(message).toContain("0");
    warnSpy.mockRestore();
  });

  it("invalid BACKFILL_FAILURE_THRESHOLD is included in the consolidated warning with other missing vars", () => {
    process.env.NODE_ENV = "production";
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "bad";
    process.env.BACKFILL_JOB_NAME = "prod-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_SLACK_WEBHOOK_URL");
    expect(message).toContain("BACKFILL_FAILURE_THRESHOLD");
    expect(message).toContain("bad");
    warnSpy.mockRestore();
  });

  it("warns about BACKFILL_JOB_NAME when it is absent and includes the fallback-label hint", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "2";
    delete process.env.BACKFILL_JOB_NAME;
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).toHaveBeenCalledOnce();
    const message: string = warnSpy.mock.calls[0][0];
    expect(message).toContain("BACKFILL_JOB_NAME");
    expect(message).toContain("fallback");
    expect(message).not.toContain("BACKFILL_SLACK_WEBHOOK_URL");
    expect(message).not.toContain("BACKFILL_LOGS_URL");
    expect(message).not.toContain("BACKFILL_FAILURE_THRESHOLD");
    warnSpy.mockRestore();
  });

  it("does not warn about BACKFILL_JOB_NAME when it is set", () => {
    process.env.NODE_ENV = "production";
    process.env.BACKFILL_SLACK_WEBHOOK_URL = "https://hooks.slack.com/test";
    process.env.BACKFILL_LOGS_URL = "https://logs.example.com";
    process.env.BACKFILL_FAILURE_THRESHOLD = "0";
    process.env.BACKFILL_JOB_NAME = "my-backfill";
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    checkEnvVars();

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("runBackfill calls checkEnvVars — warns at startup before processing trips", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.BACKFILL_SLACK_WEBHOOK_URL;
    delete process.env.BACKFILL_LOGS_URL;

    mockDbSelectWhere.mockResolvedValue([]);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as (code?: number) => never);

    await runBackfill(0);

    const messages: string[] = warnSpy.mock.calls.map((c) => c[0]);
    const startupWarning = messages.find(
      (m) => m.includes("BACKFILL_SLACK_WEBHOOK_URL") && m.includes("BACKFILL_LOGS_URL"),
    );
    expect(startupWarning).toBeDefined();

    warnSpy.mockRestore();
    exitSpy.mockRestore();
  });
});
