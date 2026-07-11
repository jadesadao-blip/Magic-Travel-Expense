/**
 * Tests for the parseLocalDate-based formatDate pattern used across
 * advances.tsx, admin/deletedRecords.tsx, finance/export.tsx, and
 * admin/auditTrail.tsx.
 *
 * All tests run under TZ=America/New_York (UTC-5 in winter, UTC-4 in summer),
 * configured in package.json. This offset makes the timezone-shift bug
 * observable: a naive `new Date("2026-01-15")` resolves to UTC midnight which
 * is Jan 14 at 19:00 local time — causing the display to show the wrong day.
 *
 * The fix in every module is to replace `new Date(dateString)` with
 * `parseLocalDate(dateString)`, which appends "T00:00:00" so the engine
 * interprets it as local midnight instead of UTC midnight.
 */

import { describe, it, expect } from "vitest";
import { parseLocalDate } from "../date";

describe("parseLocalDate — timezone-shift guard for formatDate helpers", () => {
  it("runner is in a UTC-negative timezone (prerequisite for this test suite)", () => {
    expect(new Date().getTimezoneOffset()).toBeGreaterThan(0);
  });

  describe("date-only strings fed to toLocaleDateString (advances / deletedRecords / export / auditTrail)", () => {
    it("naive new Date() shifts Jan 15 to Jan 14 under UTC-5", () => {
      const d = new Date("2026-01-15");
      expect(d.getDate()).not.toBe(15);
    });

    it("parseLocalDate keeps Jan 15 as Jan 15", () => {
      const d = parseLocalDate("2026-01-15");
      expect(d.getFullYear()).toBe(2026);
      expect(d.getMonth()).toBe(0);
      expect(d.getDate()).toBe(15);
    });

    it("parseLocalDate keeps Dec 31 as Dec 31 (year-boundary)", () => {
      const d = parseLocalDate("2025-12-31");
      expect(d.getFullYear()).toBe(2025);
      expect(d.getMonth()).toBe(11);
      expect(d.getDate()).toBe(31);
    });

    it("parseLocalDate keeps Jun 18 as Jun 18 (summer / UTC-4)", () => {
      const d = parseLocalDate("2026-06-18");
      expect(d.getFullYear()).toBe(2026);
      expect(d.getMonth()).toBe(5);
      expect(d.getDate()).toBe(18);
    });

    it("passes through a full ISO timestamp unchanged", () => {
      const iso = "2026-01-15T10:30:00.000Z";
      expect(parseLocalDate(iso).getTime()).toBe(new Date(iso).getTime());
    });
  });

  describe("date arithmetic for fallback date generation from date-only strings", () => {
    /**
     * The old code did:
     *   const d = new Date(startDate);       // UTC midnight → wrong local day
     *   d.setDate(d.getDate() + N);           // arithmetic on wrong starting day
     *   expenseDate = d.toISOString().slice(0, 10); // back to UTC → still wrong
     *
     * The fix:
     *   const d = parseLocalDate(startDate); // local midnight
     *   d.setDate(d.getDate() + N);          // arithmetic on correct local day
     *   extract YYYY-MM-DD via getFullYear/getMonth/getDate (local)
     */

    function advanceDateLocally(startDate: string, daysToAdd: number): string {
      const d = parseLocalDate(startDate);
      d.setDate(d.getDate() + daysToAdd);
      const y = d.getFullYear();
      const mo = String(d.getMonth() + 1).padStart(2, "0");
      const dy = String(d.getDate()).padStart(2, "0");
      return `${y}-${mo}-${dy}`;
    }

    it("day 0 offset returns the start date unchanged", () => {
      expect(advanceDateLocally("2026-01-15", 0)).toBe("2026-01-15");
    });

    it("day +1 returns the next day", () => {
      expect(advanceDateLocally("2026-01-15", 1)).toBe("2026-01-16");
    });

    it("crosses a month boundary correctly", () => {
      expect(advanceDateLocally("2026-01-31", 1)).toBe("2026-02-01");
    });

    it("crosses a year boundary correctly", () => {
      expect(advanceDateLocally("2025-12-31", 1)).toBe("2026-01-01");
    });

    it("fixed approach (parseLocalDate + local getters) produces stable results regardless of UTC offset", () => {
      /**
       * The naive approach mixes UTC parsing with local getDate() and then back
       * to UTC via toISOString(). Under UTC-negative offsets the errors happen
       * to cancel out, but under UTC-positive offsets (e.g. Laos at UTC+7) the
       * calculation breaks. The fixed approach always uses local midnight as the
       * base, so local arithmetic + local extraction is consistent in every TZ.
       */
      expect(advanceDateLocally("2026-01-15", 0)).toBe("2026-01-15");
      expect(advanceDateLocally("2026-01-15", 1)).toBe("2026-01-16");
      expect(advanceDateLocally("2026-01-15", 4)).toBe("2026-01-19");
    });
  });
});
