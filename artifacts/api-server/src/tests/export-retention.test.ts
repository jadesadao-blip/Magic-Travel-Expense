/**
 * Unit tests for the parseRetentionDays helper in routes/export.ts.
 *
 * Verifies that bad EXPORT_LOG_RETENTION_DAYS values fall back to 90 and
 * emit a logger.warn, while valid values are returned as-is.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Hoist the spy so it is available inside the vi.mock factory
// ---------------------------------------------------------------------------

const { mockWarn } = vi.hoisted(() => ({ mockWarn: vi.fn() }));

vi.mock("../lib/logger", () => ({
  logger: { warn: mockWarn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

// Import after mocks are in place
import { parseRetentionDays } from "../routes/export";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("parseRetentionDays", () => {
  beforeEach(() => {
    mockWarn.mockClear();
  });

  it("returns 90 when the value is undefined", () => {
    expect(parseRetentionDays(undefined)).toBe(90);
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("returns 90 when the value is an empty string", () => {
    expect(parseRetentionDays("")).toBe(90);
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("returns the parsed value for a valid positive integer", () => {
    expect(parseRetentionDays("30")).toBe(30);
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("accepts the minimum valid value (1)", () => {
    expect(parseRetentionDays("1")).toBe(1);
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("accepts the maximum valid value (3650)", () => {
    expect(parseRetentionDays("3650")).toBe(3650);
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it("falls back to 90 and warns when the value is not numeric", () => {
    expect(parseRetentionDays("abc")).toBe(90);
    expect(mockWarn).toHaveBeenCalledOnce();
    expect(mockWarn.mock.calls[0][1]).toMatch(/invalid/);
  });

  it("falls back to 90 and warns when the value is 0", () => {
    expect(parseRetentionDays("0")).toBe(90);
    expect(mockWarn).toHaveBeenCalledOnce();
  });

  it("falls back to 90 and warns when the value is negative", () => {
    expect(parseRetentionDays("-10")).toBe(90);
    expect(mockWarn).toHaveBeenCalledOnce();
  });

  it("falls back to 90 and warns when the value exceeds 3650", () => {
    expect(parseRetentionDays("3651")).toBe(90);
    expect(mockWarn).toHaveBeenCalledOnce();
  });

  it("falls back to 90 and warns for a very large number", () => {
    expect(parseRetentionDays("99999")).toBe(90);
    expect(mockWarn).toHaveBeenCalledOnce();
  });

  it("includes the bad value in the warning context", () => {
    parseRetentionDays("bad_value");
    expect(mockWarn).toHaveBeenCalledOnce();
    const [context] = mockWarn.mock.calls[0];
    expect(context).toMatchObject({ EXPORT_LOG_RETENTION_DAYS: "bad_value" });
  });
});
