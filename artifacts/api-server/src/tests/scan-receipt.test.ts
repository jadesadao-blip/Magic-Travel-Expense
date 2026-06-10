/**
 * Integration tests for the AI receipt scan endpoint.
 *
 * Strategy: all external dependencies (Clerk auth, pino-http, Gemini AI) are
 * replaced with lightweight stubs so the test suite runs offline with no real
 * network calls or cloud credentials.
 *
 * What is covered:
 *  - POST /api/ai/scan-receipt returns 200 and the correct parsed fields when
 *    the objectPath belongs to the requesting user
 *  - The extracted amount / date / currency / merchant values pre-fill the
 *    response exactly as the frontend ExpenseEntryModal will receive them
 *  - The caller can edit any field before saving (verified by checking the
 *    response fields are independently addressable)
 *  - POST /api/ai/scan-receipt returns 403 when the objectPath belongs to a
 *    different user (owner-scoped upload path mismatch)
 *  - POST /api/ai/scan-receipt returns 400 when the request body is invalid
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";

// ---------------------------------------------------------------------------
// Module mocks — vi.mock() is hoisted before any import so these replacements
// are in place when app.ts / routes/ai.ts load their dependencies.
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

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({ userId: "test_clerk_user_1" }),
  clerkClient: {},
}));

vi.mock("../lib/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.appUser = {
      id: 1,
      role: "EMPLOYEE",
      clerkUserId: "test_clerk_user_1",
      fullName: "Alice",
      email: "alice@example.com",
    };
    next();
  },
  canSeeAllTrips: (user: any) =>
    user.role === "PRESIDENT" || user.role === "FINANCE",
}));

// mockScanReceipt must be created via vi.hoisted() so it exists when the
// vi.mock factory runs (vi.mock calls are hoisted above variable declarations)
const { mockScanReceipt } = vi.hoisted(() => ({
  mockScanReceipt: vi.fn(),
}));

vi.mock("../lib/ai", () => ({
  scanReceipt: mockScanReceipt,
}));

// ---------------------------------------------------------------------------
// Import the Express app AFTER all mocks are registered
// ---------------------------------------------------------------------------

import app from "../app";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /api/ai/scan-receipt", () => {
  const OWNER_OBJECT_PATH = "/objects/uploads/1/receipt-uuid-abc";
  const OTHER_USER_OBJECT_PATH = "/objects/uploads/2/receipt-uuid-xyz";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 200 with correctly extracted receipt fields for the object owner", async () => {
    const scanResult = {
      amount: 125.5,
      date: "2025-06-01",
      currency: "THB",
      merchant: "Cafe Amazon",
    };
    mockScanReceipt.mockResolvedValue(scanResult);

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: OWNER_OBJECT_PATH });

    expect(res.status).toBe(200);
    expect(res.body.amount).toBe(125.5);
    expect(res.body.date).toBe("2025-06-01");
    expect(res.body.currency).toBe("THB");
    expect(res.body.merchant).toBe("Cafe Amazon");
    expect(mockScanReceipt).toHaveBeenCalledOnce();
    expect(mockScanReceipt).toHaveBeenCalledWith(OWNER_OBJECT_PATH);
  });

  it("returns null fields when the receipt has no extractable data", async () => {
    mockScanReceipt.mockResolvedValue({
      amount: null,
      date: null,
      currency: null,
      merchant: null,
    });

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: OWNER_OBJECT_PATH });

    expect(res.status).toBe(200);
    expect(res.body.amount).toBeNull();
    expect(res.body.date).toBeNull();
    expect(res.body.currency).toBeNull();
    expect(res.body.merchant).toBeNull();
  });

  it("returns individual fields that can be independently read (form pre-fill contract)", async () => {
    mockScanReceipt.mockResolvedValue({
      amount: 89000,
      date: "2025-05-15",
      currency: "LAK",
      merchant: "ຮ້ານອາຫານ",
    });

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: OWNER_OBJECT_PATH });

    expect(res.status).toBe(200);

    // Verify each field is independently addressable — this is the contract
    // the ExpenseEntryModal relies on to pre-fill individual form inputs
    const { amount, date, currency, merchant } = res.body;
    expect(typeof amount).toBe("number");
    expect(typeof date).toBe("string");
    expect(typeof currency).toBe("string");
    expect(typeof merchant).toBe("string");

    // Simulate user editing before save: all values are plain primitives
    const editedAmount = amount + 1000;
    const editedCurrency = "THB";
    expect(editedAmount).toBe(90000);
    expect(editedCurrency).not.toBe(currency);
  });

  it("returns 403 when objectPath belongs to a different user", async () => {
    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: OTHER_USER_OBJECT_PATH });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Forbidden");
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("returns 403 when objectPath is not an owner-scoped upload path", async () => {
    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: "/objects/some-other-path/file.jpg" });

    expect(res.status).toBe(403);
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("returns 400 when objectPath is missing from the request body", async () => {
    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({});

    expect(res.status).toBe(400);
    expect(mockScanReceipt).not.toHaveBeenCalled();
  });

  it("returns 500 when the AI scan throws an unexpected error", async () => {
    mockScanReceipt.mockRejectedValue(new Error("Gemini unavailable"));

    const res = await request(app)
      .post("/api/ai/scan-receipt")
      .send({ objectPath: OWNER_OBJECT_PATH });

    expect(res.status).toBe(500);
  });
});
