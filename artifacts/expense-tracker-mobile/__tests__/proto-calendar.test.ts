/**
 * Calendar and date-range logic.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Date maths fails quietly and regionally. The three traps guarded here:
 *
 *  • `new Date("2026-07-12")` parses as UTC midnight, so in any negative-offset
 *    timezone it renders as the 11th. The whole suite runs under
 *    TZ=America/New_York (see package.json) precisely so this would fail if the
 *    parsing ever reverted to the built-in.
 *  • Month grids that change height between months, shifting tap targets.
 *  • Range selection that rejects an out-of-order tap instead of restarting.
 */

import {
  addDays,
  buildMonthGrid,
  daysBetween,
  formatLao,
  isBetween,
  isRangeEnd,
  nightsInRange,
  parseIso,
  selectInRange,
  toIso,
} from "@/utils/calendar";

describe("parsing and formatting", () => {
  it("parses an ISO date as local midnight, not UTC", () => {
    // The regression this guards: under TZ=America/New_York, `new Date(iso)`
    // yields the previous day.
    const d = parseIso("2026-07-12");
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(6);
    expect(d.getDate()).toBe(12);
  });

  it("round-trips through toIso unchanged", () => {
    // 2024 is a leap year; 2026 is not, so 2026-02-29 is deliberately absent.
    for (const iso of ["2026-01-01", "2026-02-28", "2026-12-31", "2024-02-29"]) {
      expect(toIso(parseIso(iso))).toBe(iso);
    }
  });

  it("normalises an impossible date rather than producing garbage", () => {
    // 2026 is not a leap year. Rolling forward is what the platform Date does,
    // and it is preferable to NaN — but callers should not construct these.
    expect(toIso(parseIso("2026-02-29"))).toBe("2026-03-01");
  });

  it("formats in Lao with and without the year", () => {
    expect(formatLao("2026-07-12")).toBe("12 ກໍລະກົດ 2026");
    expect(formatLao("2026-07-12", { withYear: false })).toBe("12 ກໍລະກົດ");
  });
});

describe("day arithmetic", () => {
  it("counts an inclusive range", () => {
    expect(daysBetween("2026-07-12", "2026-07-18")).toBe(7);
    expect(daysBetween("2026-07-12", "2026-07-12")).toBe(1);
  });

  it("counts across a month boundary", () => {
    expect(daysBetween("2026-01-30", "2026-02-02")).toBe(4);
  });

  it("counts across a leap day", () => {
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(3);
  });

  it("counts across the daylight-saving transition", () => {
    // US DST begins 8 March 2026; the day is 23 hours long. Flooring would
    // drop a day here.
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(3);
  });

  it("returns zero when the end precedes the start", () => {
    expect(daysBetween("2026-07-18", "2026-07-12")).toBe(0);
  });

  it("adds days across boundaries", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });
});

describe("month grid", () => {
  it("always returns six weeks so the calendar never changes height", () => {
    for (const [y, m] of [
      [2026, 0],
      [2026, 1],
      [2026, 6],
      [2024, 1],
    ] as const) {
      expect(buildMonthGrid(y, m)).toHaveLength(42);
    }
  });

  it("starts the grid on a Sunday", () => {
    const grid = buildMonthGrid(2026, 6);
    expect(parseIso(grid[0].iso).getDay()).toBe(0);
  });

  it("marks adjacent-month padding as out of month", () => {
    // 1 July 2026 is a Wednesday, so the grid opens with three June days.
    const grid = buildMonthGrid(2026, 6);
    expect(grid[0].inMonth).toBe(false);
    const inMonth = grid.filter((c) => c.inMonth);
    expect(inMonth).toHaveLength(31);
    expect(inMonth[0].iso).toBe("2026-07-01");
    expect(inMonth[30].iso).toBe("2026-07-31");
  });

  it("produces consecutive days with no gaps or repeats", () => {
    const grid = buildMonthGrid(2026, 1);
    for (let i = 1; i < grid.length; i++) {
      expect(grid[i].iso).toBe(addDays(grid[i - 1].iso, 1));
    }
  });
});

describe("range selection", () => {
  const empty = { start: null, end: null };

  it("sets the start on the first tap", () => {
    expect(selectInRange(empty, "2026-07-12")).toEqual({ start: "2026-07-12", end: null });
  });

  it("sets the end on the second tap", () => {
    const first = selectInRange(empty, "2026-07-12");
    expect(selectInRange(first, "2026-07-18")).toEqual({
      start: "2026-07-12",
      end: "2026-07-18",
    });
  });

  it("restarts from an earlier tap instead of rejecting it", () => {
    // Picking the end first is common; an error message here would be hostile.
    const first = selectInRange(empty, "2026-07-18");
    expect(selectInRange(first, "2026-07-12")).toEqual({ start: "2026-07-12", end: null });
  });

  it("starts a fresh range once one is complete", () => {
    const done = { start: "2026-07-12", end: "2026-07-18" };
    expect(selectInRange(done, "2026-08-01")).toEqual({ start: "2026-08-01", end: null });
  });

  it("allows a single-day trip", () => {
    const first = selectInRange(empty, "2026-07-12");
    expect(selectInRange(first, "2026-07-12")).toEqual({
      start: "2026-07-12",
      end: "2026-07-12",
    });
  });
});

describe("range helpers", () => {
  const range = { start: "2026-07-12", end: "2026-07-18" };

  it("identifies the two endpoints", () => {
    expect(isRangeEnd("2026-07-12", range)).toBe("start");
    expect(isRangeEnd("2026-07-18", range)).toBe("end");
    expect(isRangeEnd("2026-07-15", range)).toBeNull();
  });

  it("identifies interior days, excluding the endpoints", () => {
    expect(isBetween("2026-07-15", range)).toBe(true);
    expect(isBetween("2026-07-12", range)).toBe(false);
    expect(isBetween("2026-07-19", range)).toBe(false);
  });

  it("reports nothing between an incomplete range", () => {
    expect(isBetween("2026-07-15", { start: "2026-07-12", end: null })).toBe(false);
  });

  it("counts one fewer night than days", () => {
    expect(nightsInRange(range)).toBe(6);
    expect(nightsInRange({ start: "2026-07-12", end: "2026-07-12" })).toBe(0);
    expect(nightsInRange({ start: null, end: null })).toBe(0);
  });
});
