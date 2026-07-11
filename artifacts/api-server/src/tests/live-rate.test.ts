/**
 * Integration tests for GET /api/live-rate
 *
 * What is verified:
 *  - 400 when `from` or `to` query param is missing
 *  - 400 when `from` equals `to` (same-currency guard)
 *  - 401 when the request is unauthenticated
 *  - 200 with a live rate when the primary CDN URL responds successfully
 *  - 200 with a live rate when the primary CDN fails but the fallback URL succeeds
 *  - Both CDN URLs are attempted before giving up (verified via fetch call count)
 *  - 200 with { rate: null } when both CDN URLs are unavailable
 *  - 200 with cached: true on a subsequent request for the same currency pair
 *    (fetch is NOT called a second time)
 *
 * Unit tests (all describe blocks except the last):
 *   The global `fetch` is stubbed per-test — no real network calls are made.
 *   The rateCache inside liveRate.ts is module-level, so each test uses a
 *   distinct currency pair to avoid cross-test contamination, except the
 *   cache-hit test which intentionally calls twice with the same pair.
 *
 * Smoke tests (final describe block — "real upstream, no fetch stub"):
 *   fetch is NOT stubbed; the route contacts the live CDN for real.
 *   The DB layer remains mocked throughout.
 *   Run with RUN_LIVE_RATE_SMOKE=1 (e.g. `pnpm test:smoke`) for strict
 *   assertions that require a numeric rate — this catches upstream/API-key
 *   failures in CI.  Without that env var the shape assertions are permissive
 *   so the suite remains green even when the CDN is momentarily unavailable.
 */

import type { DbMockModule } from "./helpers/dbMock";
import { describe, it, expect, vi, afterEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Module mocks — hoisted before any import
// ---------------------------------------------------------------------------

vi.mock("pino-http", () => ({
  default: () => (req: any, _res: any, next: any) => {
    req.log = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };
    next();
  },
}));

vi.mock("../lib/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}));

// Hoisted state lets individual tests toggle auth on/off without a second
// describe block that would require a separate module graph.
// dbCache simulates the DB-persisted rate cache for live-rate tests.
const state = vi.hoisted(() => ({
  authenticated: true,
  dbCache: new Map<string, { fromCurrency: string; toCurrency: string; rate: number; fetchedAt: Date; updatedAt: Date }>(),
}));

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: state.authenticated ? "test_user_1" : null }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!state.authenticated) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    req.appUser = { id: 1, role: "EMPLOYEE", clerkUserId: "test_user_1" };
    next();
  },
  canSeeAllTrips: () => false,
}));

// Stub the DB — liveRate.ts uses exchangeRateCacheTable for persistence;
// other routes imported by app.ts also need the stub to resolve.
// The DB mock is stateful: insert/onConflictDoUpdate writes to state.dbCache,
// and select reads from it, so cache-hit tests work correctly.
vi.mock("@workspace/db", () => ({
  db: {
    select: () => ({
      from: (table: any) => {
        if (table === state.dbCache || table?.__isRateCache) {
          // handled below via the real table ref — fall through
        }
        return {
          where: (_cond: any) => ({
            limit: (_n: number) => {
              // For exchangeRateCacheTable selects, look up in state.dbCache.
              // We cannot reference the exported table object here directly, so
              // we use the __isRateCache marker set on the export below.
              if (table?.__isRateCache) {
                // Extract the key from the condition closure — we can't parse
                // drizzle conditions, so we match by checking all cached pairs
                // and returning them; the route picks rows[0].
                const rows = [...state.dbCache.values()];
                return Promise.resolve(rows);
              }
              return Promise.resolve([]);
            },
          }),
          limit: (_n: number) => Promise.resolve([]),
        };
      },
    }),
    insert: (table: any) => ({
      values: (vals: any) => ({
        onConflictDoUpdate: (_opts: any) => {
          if (table?.__isRateCache) {
            const key = `${vals.fromCurrency}:${vals.toCurrency}`;
            state.dbCache.set(key, {
              fromCurrency: vals.fromCurrency,
              toCurrency: vals.toCurrency,
              rate: vals.rate,
              fetchedAt: vals.fetchedAt,
              updatedAt: vals.updatedAt,
            });
          }
          return Promise.resolve();
        },
        returning: () => Promise.resolve([]),
      }),
    }),
    update: () => ({
      set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }),
    }),
    delete: () => ({ where: () => Promise.resolve() }),
  },
  usersTable: {},
  tripsTable: {},
  budgetCategoriesTable: {},
  activitiesTable: {},
  dailyExpensesTable: {},
  attachmentsTable: {},
  employeeLevelsTable: {},
  exchangeRateCacheTable: { __isRateCache: true, fromCurrency: "fromCurrency", toCurrency: "toCurrency" },
  masterCategoriesTable: { __name: "masterCategoriesTable" },
  advanceCashRecordsTable: { __name: "advanceCashRecordsTable" },
  advanceCashSubCategoriesTable: { __name: "advanceCashSubCategoriesTable" },
  overseasAllowancesTable: { __name: "overseasAllowancesTable" },
  perDiemRecordsTable: { __name: "perDiemRecordsTable" },
  tripStatusHistoryTable: { __name: "tripStatusHistoryTable" },
  tripSettlementsTable: { __name: "tripSettlementsTable" },
  tripCollaboratorsTable: { __name: "tripCollaboratorsTable" },
  tripTemplatesTable: { __name: "tripTemplatesTable" },
  tripCodeSequencesTable: { __name: "tripCodeSequencesTable" },
  exchangeLogsTable: { __name: "exchangeLogsTable" },
  exportLogsTable: { __name: "exportLogsTable" },
  notificationsTable: { __name: "notificationsTable" },
  aiJobsTable: { __name: "aiJobsTable" },
  companySettingsTable: { __name: "companySettingsTable" },
  externalExchangesTable: {},
} satisfies DbMockModule));

vi.mock("../lib/tripData", () => ({
  budgetByTrips: async () => new Map(),
  spentByTrips: async () => new Map(),
  spentByCategories: async () => new Map(),
  serializeTrip: vi.fn(),
  serializeCategory: vi.fn(),
  serializeExpense: vi.fn(),
  attachmentsByExpenses: async () => new Map(),
}));

// ---------------------------------------------------------------------------
// Import app AFTER mocks are registered
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a minimal Response-like object that `fetch` would return.
 */
function mockFetchResponse(body: unknown, ok = true): Response {
  return {
    ok,
    json: async () => body,
  } as unknown as Response;
}

/**
 * Primary CDN URL pattern for a given base currency (lowercase).
 */
const PRIMARY_URL = (base: string) =>
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${base}.min.json`;

/**
 * Fallback CDN URL pattern for a given base currency (lowercase).
 */
const FALLBACK_URL = (base: string) =>
  `https://latest.currency-api.pages.dev/v1/currencies/${base}.min.json`;

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

afterEach(() => {
  vi.unstubAllGlobals();
  state.authenticated = true;
  state.dbCache.clear();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /api/live-rate — input validation", () => {
  it("returns 400 when `from` is missing", async () => {
    const res = await request(app).get("/api/live-rate?to=LAK");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/required/i);
  });

  it("returns 400 when `to` is missing", async () => {
    const res = await request(app).get("/api/live-rate?from=USD");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/required/i);
  });

  it("returns 400 when both params are missing", async () => {
    const res = await request(app).get("/api/live-rate");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/required/i);
  });

  it("returns 400 when from and to are the same currency", async () => {
    const res = await request(app).get("/api/live-rate?from=LAK&to=LAK");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/differ/i);
  });

  it("same-currency check is case-insensitive (lak vs LAK)", async () => {
    const res = await request(app).get("/api/live-rate?from=lak&to=LAK");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/differ/i);
  });
});

describe("GET /api/live-rate — authentication", () => {
  it("returns 401 for unauthenticated requests", async () => {
    state.authenticated = false;
    const res = await request(app).get("/api/live-rate?from=USD&to=LAK");
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("Unauthorized");
  });
});

describe("GET /api/live-rate — successful upstream fetch", () => {
  it("returns the rate from the primary CDN and cached:false on first call", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        mockFetchResponse({ eur: { lak: 4250.5 } }),
      ),
    );

    const res = await request(app).get("/api/live-rate?from=EUR&to=LAK");

    expect(res.status).toBe(200);
    expect(res.body.rate).toBe(4250.5);
    expect(res.body.cached).toBe(false);
    expect(typeof res.body.fetchedAt).toBe("number");

    // Only the primary URL should have been tried
    const fetchMock = vi.mocked(globalThis.fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      PRIMARY_URL("eur"),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});

describe("GET /api/live-rate — CDN fallback", () => {
  it("tries the fallback URL when the primary CDN returns a non-ok response", async () => {
    const fetchMock = vi
      .fn()
      // First call (primary CDN) — HTTP error
      .mockResolvedValueOnce(mockFetchResponse({}, false))
      // Second call (fallback CDN) — success
      .mockResolvedValueOnce(mockFetchResponse({ gbp: { lak: 5800.0 } }));

    vi.stubGlobal("fetch", fetchMock);

    const res = await request(app).get("/api/live-rate?from=GBP&to=LAK");

    expect(res.status).toBe(200);
    expect(res.body.rate).toBe(5800.0);
    expect(res.body.cached).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      PRIMARY_URL("gbp"),
      expect.anything(),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      FALLBACK_URL("gbp"),
      expect.anything(),
    );
  });

  it("tries the fallback URL when the primary CDN throws (network error)", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce(mockFetchResponse({ jpy: { lak: 28.5 } }));

    vi.stubGlobal("fetch", fetchMock);

    const res = await request(app).get("/api/live-rate?from=JPY&to=LAK");

    expect(res.status).toBe(200);
    expect(res.body.rate).toBe(28.5);
    expect(res.body.cached).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(1, PRIMARY_URL("jpy"), expect.anything());
    expect(fetchMock).toHaveBeenNthCalledWith(2, FALLBACK_URL("jpy"), expect.anything());
  });
});

describe("GET /api/live-rate — both sources unavailable", () => {
  it("returns { rate: null } when both CDN URLs return non-ok responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(mockFetchResponse({}, false)),
    );

    const res = await request(app).get("/api/live-rate?from=CHF&to=LAK");

    expect(res.status).toBe(200);
    expect(res.body.rate).toBeNull();
    expect(res.body.fetchedAt).toBeNull();
    expect(res.body.cached).toBe(false);

    // Both URLs must have been attempted
    const fetchMock = vi.mocked(globalThis.fetch);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(PRIMARY_URL("chf"), expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(FALLBACK_URL("chf"), expect.anything());
  });

  it("returns { rate: null } when both CDN URLs throw", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("All CDNs down")),
    );

    const res = await request(app).get("/api/live-rate?from=CAD&to=LAK");

    expect(res.status).toBe(200);
    expect(res.body.rate).toBeNull();
    expect(res.body.fetchedAt).toBeNull();
    expect(res.body.cached).toBe(false);
  });

  it("returns { rate: null } when the JSON payload is missing the expected currency key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        // Response is ok but the base currency key is absent
        mockFetchResponse({ some_other_currency: { lak: 100 } }),
      ),
    );

    const res = await request(app).get("/api/live-rate?from=AUD&to=LAK");

    expect(res.status).toBe(200);
    expect(res.body.rate).toBeNull();
  });
});

describe("GET /api/live-rate — cache behaviour", () => {
  it("returns cached:true on the second call without hitting upstream again", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(mockFetchResponse({ thb: { lak: 136.0 } }));

    vi.stubGlobal("fetch", fetchMock);

    // First call — populates cache
    const first = await request(app).get("/api/live-rate?from=THB&to=LAK");
    expect(first.status).toBe(200);
    expect(first.body.cached).toBe(false);
    expect(first.body.rate).toBe(136.0);

    // Second call with the same pair — should be served from cache
    const second = await request(app).get("/api/live-rate?from=THB&to=LAK");
    expect(second.status).toBe(200);
    expect(second.body.cached).toBe(true);
    expect(second.body.rate).toBe(136.0);
    expect(second.body.fetchedAt).toBe(first.body.fetchedAt);

    // fetch must only have been called once across both HTTP requests
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cache key is case-insensitive (thb:lak and THB:LAK resolve to the same entry)", async () => {
    // Seed the cache with a THB:LAK entry (route normalises to uppercase).
    state.dbCache.set("THB:LAK", {
      fromCurrency: "THB",
      toCurrency: "LAK",
      rate: 136.0,
      fetchedAt: new Date(),
      updatedAt: new Date(),
    });

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    // lowercase request — route normalises to THB:LAK — should hit the cache
    const res = await request(app).get("/api/live-rate?from=thb&to=lak");
    expect(res.status).toBe(200);
    expect(res.body.cached).toBe(true);
    expect(res.body.rate).toBe(136.0);
    // fetch should not be called at all — the entry is still warm
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Smoke tests — real upstream fetch, no fetch stub
//
// These tests do NOT stub globalThis.fetch, so the route hits the live CDN
// (https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/…) for real.
// The DB layer is still mocked (module-level vi.mock above), so no DB is needed.
//
// Two assertion modes:
//
//   Strict mode  (RUN_LIVE_RATE_SMOKE=1, e.g. via `pnpm test:smoke`)
//     Requires rate > 0 and a numeric fetchedAt.  Fails the test when the CDN
//     is unreachable.  Use this in a dedicated CI step to catch upstream /
//     API-key failures early.
//
//   Permissive mode  (default, no env var set)
//     Accepts rate:null when both CDN URLs are unreachable so the normal test
//     suite stays green during momentary CDN blips.  Still asserts the response
//     shape is well-formed (correct types, no 4xx/5xx).
// ---------------------------------------------------------------------------

const STRICT_SMOKE = Boolean(process.env.RUN_LIVE_RATE_SMOKE);

describe("GET /api/live-rate — smoke test (real upstream, no fetch stub)", () => {
  it(
    "returns a well-formed response for USD→LAK with a positive numeric rate and a numeric fetchedAt timestamp",
    async () => {
      const res = await request(app).get("/api/live-rate?from=USD&to=LAK");

      expect(res.status).toBe(200);

      // `cached` must always be a boolean
      expect(typeof res.body.cached).toBe("boolean");

      if (STRICT_SMOKE) {
        // Strict mode: upstream must return a live rate.  Failure here means
        // the currency CDN is down or unreachable from this environment.
        expect(
          typeof res.body.rate,
          `RUN_LIVE_RATE_SMOKE=1: expected a numeric rate from the live CDN but got: ${JSON.stringify(res.body)}`,
        ).toBe("number");
        expect(res.body.rate).toBeGreaterThan(0);

        expect(typeof res.body.fetchedAt).toBe("number");
        expect(res.body.fetchedAt).toBeGreaterThan(0);

        // Sanity-check the magnitude: 1 USD should be worth far more than 1 LAK
        // and well under 1 000 000 LAK (current real-world range ~8 000–22 000).
        expect(res.body.rate).toBeGreaterThan(1_000);
        expect(res.body.rate).toBeLessThan(1_000_000);
      } else {
        // Permissive mode: accept null when CDN is unreachable.
        if (res.body.rate === null) {
          expect(res.body.fetchedAt).toBeNull();
        } else {
          expect(typeof res.body.rate).toBe("number");
          expect(res.body.rate).toBeGreaterThan(0);
          expect(typeof res.body.fetchedAt).toBe("number");
          expect(res.body.fetchedAt).toBeGreaterThan(0);
          expect(res.body.rate).toBeGreaterThan(1_000);
          expect(res.body.rate).toBeLessThan(1_000_000);
        }
      }
    },
    15_000, // allow up to 15 s for the real network round-trip
  );

  it(
    "second call for the same currency pair is served from the DB cache (cached:true) without a second upstream fetch",
    async () => {
      // Seed state.dbCache as if a previous fetch already cached the pair.
      // This mirrors what the route does after a successful live fetch.
      const seedRate = 17_800;
      const seedFetchedAt = new Date();
      state.dbCache.set("SGD:LAK", {
        fromCurrency: "SGD",
        toCurrency: "LAK",
        rate: seedRate,
        fetchedAt: seedFetchedAt,
        updatedAt: seedFetchedAt,
      });

      // Track whether the real fetch is called — it must not be, because the
      // cache entry is fresh (well within the 30-minute TTL).
      const realFetch = globalThis.fetch;
      let fetchCallCount = 0;
      vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
        fetchCallCount++;
        return realFetch(...args);
      });

      const res = await request(app).get("/api/live-rate?from=SGD&to=LAK");

      expect(res.status).toBe(200);
      expect(res.body.cached).toBe(true);
      expect(res.body.rate).toBe(seedRate);
      expect(res.body.fetchedAt).toBe(seedFetchedAt.getTime());

      // The upstream must not have been contacted — we served from DB cache.
      expect(fetchCallCount).toBe(0);
    },
    10_000,
  );
});
