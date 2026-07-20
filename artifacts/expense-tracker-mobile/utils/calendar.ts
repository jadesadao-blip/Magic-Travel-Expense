/**
 * Calendar grid and date-range logic.
 *
 * Pure and separate from the picker UI, because date maths is where the
 * silent bugs live: month boundaries, leap years, and the fact that
 * `new Date("2026-07-12")` parses as UTC midnight and can render as the 11th
 * for anyone west of Greenwich. Everything here works in local time on
 * `YYYY-MM-DD` strings, which is what the API stores.
 */

/** A date-only value, `YYYY-MM-DD`. */
export type IsoDate = string;

export const LAO_MONTHS_FULL = [
  "ມັງກອນ",
  "ກຸມພາ",
  "ມີນາ",
  "ເມສາ",
  "ພຶດສະພາ",
  "ມິຖຸນາ",
  "ກໍລະກົດ",
  "ສິງຫາ",
  "ກັນຍາ",
  "ຕຸລາ",
  "ພະຈິກ",
  "ທັນວາ",
];

/** Weekday initials, Sunday first — matching the grid's column order. */
export const LAO_WEEKDAYS = ["ອາ", "ຈ", "ອ", "ພ", "ພຫ", "ສຸ", "ສ"];

/**
 * Parses `YYYY-MM-DD` as local midnight.
 *
 * `new Date(iso)` would treat it as UTC and shift the day backwards in any
 * negative-offset timezone, which silently moves every date the user picked.
 */
export function parseIso(iso: IsoDate): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function toIso(date: Date): IsoDate {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayIso(): IsoDate {
  return toIso(new Date());
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  const d = parseIso(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}

/** Inclusive day count. `12th → 18th` is 7 days. */
export function daysBetween(startIso: IsoDate, endIso: IsoDate): number {
  const ms = parseIso(endIso).getTime() - parseIso(startIso).getTime();
  if (Number.isNaN(ms) || ms < 0) return 0;
  // Round rather than floor: a DST transition makes one "day" 23 or 25 hours,
  // and flooring would drop the last day of any trip spanning the change.
  return Math.round(ms / 86_400_000) + 1;
}

/** Human-readable date in Lao, e.g. "12 ກໍລະກົດ 2026". */
export function formatLao(iso: IsoDate, opts: { withYear?: boolean } = {}): string {
  const d = parseIso(iso);
  const base = `${d.getDate()} ${LAO_MONTHS_FULL[d.getMonth()]}`;
  return opts.withYear === false ? base : `${base} ${d.getFullYear()}`;
}

export interface DayCell {
  iso: IsoDate;
  day: number;
  /** False for the leading/trailing days borrowed from adjacent months. */
  inMonth: boolean;
}

/**
 * Six-week grid for a month, padded with adjacent-month days.
 *
 * Always 42 cells so the calendar does not change height between months —
 * a grid that reflows as you page through it is disorienting and shifts the
 * tap targets under the user's thumb.
 */
export function buildMonthGrid(year: number, month: number): DayCell[] {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay();
  const cells: DayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(year, month, 1 - startOffset + i);
    cells.push({
      iso: toIso(date),
      day: date.getDate(),
      inMonth: date.getMonth() === month,
    });
  }
  return cells;
}

export interface DateRange {
  start: IsoDate | null;
  end: IsoDate | null;
}

/**
 * Advances a range selection by one tap.
 *
 * The rule that makes this feel right: tapping a date *before* the pending
 * start restarts the selection there rather than rejecting the tap. Users
 * routinely pick the end first, and an error message for what is obviously a
 * new start date is hostile.
 */
export function selectInRange(current: DateRange, iso: IsoDate): DateRange {
  const { start, end } = current;
  if (!start || end) return { start: iso, end: null };
  if (iso < start) return { start: iso, end: null };
  return { start, end: iso };
}

/** True when the date falls inside a completed range (exclusive of the ends). */
export function isBetween(iso: IsoDate, range: DateRange): boolean {
  if (!range.start || !range.end) return false;
  return iso > range.start && iso < range.end;
}

export function isRangeEnd(iso: IsoDate, range: DateRange): "start" | "end" | null {
  if (range.start === iso) return "start";
  if (range.end === iso) return "end";
  return null;
}

/** Nights of accommodation implied by a range: one fewer than the day count. */
export function nightsInRange(range: DateRange): number {
  if (!range.start || !range.end) return 0;
  return Math.max(0, daysBetween(range.start, range.end) - 1);
}
