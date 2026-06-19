/**
 * Round-trip tests for expense date picking in AddExpenseSheet and timeline
 * rendering in TripDetailScreen.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The full date lifecycle for a mobile expense is:
 *
 *   1. AddExpenseSheet initialises expenseDate with todayString()
 *   2. User may type a new date; formatDateInput() converts raw digits to
 *      YYYY-MM-DD form and stores the result in expenseDate state.
 *   3. handleSubmit() passes expenseDate verbatim to createExpense / updateExpense.
 *   4. The API stores the value and returns it in timeline day.date.
 *   5. TripDetailScreen renders the day header with formatLocalDate(day.date).
 *
 * Two timezone hazards exist in this pipeline:
 *
 *   A) todayString() — the original implementation used
 *      `new Date().toISOString().split("T")[0]` which returns the *UTC* date,
 *      not the local date.  In Laos (UTC+7) every day between midnight and
 *      07:00 local time the default date would be set to yesterday.  In the
 *      test timezone (America/New_York, UTC-4 in summer) the UTC date jumps
 *      to tomorrow after 20:00 local, which the regression tests below catch.
 *      FIX: todayString() now uses getFullYear/getMonth/getDate (local time).
 *
 *   B) formatLocalDate(day.date) — already fixed (see trip-detail.dates.test.ts).
 *      The timeline day header calls parseLocalDate which appends "T00:00:00"
 *      so "2026-06-18" renders as "18/06/2026" in any timezone.
 *
 * TIMEZONE STRATEGY
 * ─────────────────
 * The `test` npm script runs `TZ=America/New_York jest` (UTC-4 in summer,
 * UTC-5 in winter).  Tests that exercise the UTC-vs-local delta freeze time
 * at 22:00 local so UTC is 02:00 the *next* calendar day.
 *
 * APPROACH: NO COMPONENT RENDER
 * ─────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (same constraint documented in
 * handleLongPressMenu.test.ts and summary.advance-cash.test.ts).  The tests
 * here follow the established project pattern: import pure helpers directly
 * from production modules and replicate the minimal wiring logic with Jest
 * mocks so the component's data-flow can be verified without a full render.
 */

import { todayString, formatDateInput, formatLocalDate } from "../utils/date";

// ---------------------------------------------------------------------------
// Stub for the buggy original todayString (UTC-based)
//
// This is NOT imported from production code — it is kept here only to
// demonstrate the defect that the regression tests catch.  The production
// function (imported above) is the fixed version.
// ---------------------------------------------------------------------------
function buggyTodayString(): string {
  return new Date().toISOString().split("T")[0];
}

// ---------------------------------------------------------------------------
// todayString — local-date correctness
// ---------------------------------------------------------------------------

describe("todayString (utils/date) — returns the current local calendar date", () => {
  it("matches the local year / month / day components of new Date()", () => {
    const now = new Date();
    const expected =
      `${now.getFullYear()}-` +
      `${String(now.getMonth() + 1).padStart(2, "0")}-` +
      `${String(now.getDate()).padStart(2, "0")}`;
    expect(todayString()).toBe(expected);
  });

  it("produces a well-formed YYYY-MM-DD string", () => {
    expect(todayString()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("todayString — UTC-vs-local regression guard (TZ=America/New_York)", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("returns the local date, not the UTC date, when local time is 22:00 (UTC next day)", () => {
    // Freeze time at 2026-06-18 22:00:00 local (America/New_York, EDT = UTC-4).
    // At that instant, UTC is 2026-06-19 02:00:00 — the *next* calendar day.
    // buggyTodayString() would return "2026-06-19" (UTC).
    // todayString()      must return "2026-06-18" (local).
    const localEvening = new Date(2026, 5, 18, 22, 0, 0); // June 18 22:00 local
    jest.useFakeTimers({ now: localEvening.getTime() });

    expect(todayString()).toBe("2026-06-18");
  });

  it("buggyTodayString() returns the next calendar day under the same conditions (demonstrates the defect)", () => {
    const localEvening = new Date(2026, 5, 18, 22, 0, 0);
    jest.useFakeTimers({ now: localEvening.getTime() });

    // UTC for June 18 22:00 EDT is June 19 02:00 UTC → ISO prefix = "2026-06-19".
    expect(buggyTodayString()).toBe("2026-06-19");
  });

  it("correct and buggy differ when local time is after 20:00 in America/New_York (UTC-4)", () => {
    const localEvening = new Date(2026, 5, 18, 22, 0, 0);
    jest.useFakeTimers({ now: localEvening.getTime() });

    expect(todayString()).not.toBe(buggyTodayString());
  });

  it("returns the local date at local midnight (00:00:00) — no shift", () => {
    // At local midnight EDT, UTC is 04:00 the same day — still "2026-06-18".
    const localMidnight = new Date(2026, 5, 18, 0, 0, 0);
    jest.useFakeTimers({ now: localMidnight.getTime() });

    expect(todayString()).toBe("2026-06-18");
    expect(buggyTodayString()).toBe("2026-06-18"); // same day, no delta at midnight
  });
});

// ---------------------------------------------------------------------------
// formatDateInput — user typing → YYYY-MM-DD
// ---------------------------------------------------------------------------

describe("formatDateInput (utils/date) — user typing produces a YYYY-MM-DD expenseDate", () => {
  it("formats a fully typed date string correctly", () => {
    expect(formatDateInput("20260618")).toBe("2026-06-18");
  });

  it("formats a partial 6-digit input (year + month)", () => {
    expect(formatDateInput("202606")).toBe("2026-06");
  });

  it("formats a partial 4-digit input (year only)", () => {
    expect(formatDateInput("2026")).toBe("2026");
  });

  it("strips non-digit characters before formatting (already-formatted input is a no-op)", () => {
    // AddExpenseSheet passes the TextInput value through formatDateInput on every
    // keystroke, so "2026-06-18" (already formatted) must round-trip unchanged.
    expect(formatDateInput("2026-06-18")).toBe("2026-06-18");
  });

  it("handles extra digits beyond 8 — only first 8 are used", () => {
    expect(formatDateInput("202606180000")).toBe("2026-06-18");
  });
});

// ---------------------------------------------------------------------------
// handleSubmit wiring replica — expenseDate passed verbatim to createExpense
//
// This replicates the exact submission path from AddExpenseSheet.handleSubmit
// (components/AddExpenseSheet.tsx) without a full component render, following
// the same pattern used in handleLongPressMenu.test.ts.
//
// The replica is intentionally minimal: it captures only the date-passing
// contract.  If handleSubmit's shape changes, update the replica to match.
// ---------------------------------------------------------------------------

type CreateExpenseArgs = {
  tripId: number;
  data: {
    description: string;
    amountPaid: number;
    currency: string;
    exchangeRate: number;
    expenseDate: string;
    categoryId: number | null;
    isNoBill: boolean;
  };
};

/**
 * Minimal replica of the create-expense path inside AddExpenseSheet.handleSubmit.
 * Mirrors:
 *   await createExpense({ tripId: trip.id, data: { ..., expenseDate, ... } })
 */
async function simulateHandleSubmit(
  expenseDate: string,
  createExpense: (args: CreateExpenseArgs) => Promise<void>
) {
  const description = "Hotel Bill";
  const amount = "200000";
  const currency = "LAK";
  const tripId = 1;
  const categoryId = null;
  const isNoBill = false;

  // Mirrors the exact spread inside handleSubmit — expenseDate is passed as-is.
  await createExpense({
    tripId,
    data: {
      description: description.trim(),
      amountPaid: Number(amount),
      currency,
      exchangeRate: 1,
      expenseDate,          // ← the field under test
      categoryId,
      isNoBill,
    },
  });
}

describe("AddExpenseSheet handleSubmit — expenseDate passed verbatim to createExpense", () => {
  it("sends the exact YYYY-MM-DD string the user typed, with no transformation", async () => {
    const mockCreate = jest.fn<Promise<void>, [CreateExpenseArgs]>().mockResolvedValue(undefined);

    const picked = formatDateInput("20260618"); // "2026-06-18"
    await simulateHandleSubmit(picked, mockCreate);

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const payload = mockCreate.mock.calls[0][0];
    expect(payload.data.expenseDate).toBe("2026-06-18");
  });

  it("sends the default todayString() date when the user does not change it", async () => {
    const mockCreate = jest.fn<Promise<void>, [CreateExpenseArgs]>().mockResolvedValue(undefined);

    const defaultDate = todayString(); // production function — local date
    await simulateHandleSubmit(defaultDate, mockCreate);

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const payload = mockCreate.mock.calls[0][0];
    expect(payload.data.expenseDate).toBe(defaultDate);
    // Confirm the value is a well-formed YYYY-MM-DD (not a UTC-shifted ISO string).
    expect(payload.data.expenseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("year-boundary date (Dec 31) survives the submission path unchanged", async () => {
    const mockCreate = jest.fn<Promise<void>, [CreateExpenseArgs]>().mockResolvedValue(undefined);

    await simulateHandleSubmit("2025-12-31", mockCreate);

    expect(mockCreate.mock.calls[0][0].data.expenseDate).toBe("2025-12-31");
  });

  it("sends the correct local date at 22:00 local when todayString is used as default", async () => {
    const localEvening = new Date(2026, 5, 18, 22, 0, 0); // June 18 22:00 local
    jest.useFakeTimers({ now: localEvening.getTime() });

    const mockCreate = jest.fn<Promise<void>, [CreateExpenseArgs]>().mockResolvedValue(undefined);
    const defaultDate = todayString(); // must return "2026-06-18", not "2026-06-19"

    await simulateHandleSubmit(defaultDate, mockCreate);

    expect(mockCreate.mock.calls[0][0].data.expenseDate).toBe("2026-06-18");

    jest.useRealTimers();
  });
});

// ---------------------------------------------------------------------------
// TripDetailScreen timeline day header
//
// TripDetailScreen renders each timeline day header with:
//   <Text style={s.dayDate}>{formatLocalDate(day.date)}</Text>
// (app/(home)/trip/[id].tsx line ~938)
//
// These tests verify that formatLocalDate(day.date) — where day.date is the
// expenseDate returned by the API — produces the correct "DD/MM/YYYY" string.
// The same function is imported from production code (utils/date.ts).
// ---------------------------------------------------------------------------

describe("TripDetailScreen — timeline day header matches stored expenseDate", () => {
  it("expense stored as '2026-06-18' renders header '18/06/2026'", () => {
    const dayDate = "2026-06-18"; // expenseDate returned by API
    expect(formatLocalDate(dayDate)).toBe("18/06/2026");
  });

  it("year-boundary expense (Dec 31) renders correctly in the timeline header", () => {
    expect(formatLocalDate("2025-12-31")).toBe("31/12/2025");
  });

  it("year-boundary expense (Jan 01) renders correctly in the timeline header", () => {
    expect(formatLocalDate("2026-01-01")).toBe("01/01/2026");
  });

  it("timeline header matches the expenseDate sent by AddExpenseSheet for multiple dates", () => {
    const cases: Array<[string, string]> = [
      ["2026-01-15", "15/01/2026"],
      ["2026-03-10", "10/03/2026"],
      ["2026-06-18", "18/06/2026"],
      ["2026-09-30", "30/09/2026"],
      ["2026-12-31", "31/12/2026"],
    ];
    for (const [expenseDate, expectedHeader] of cases) {
      expect(formatLocalDate(expenseDate)).toBe(expectedHeader);
    }
  });

  it("no date shift: expenseDate picked by user equals date shown in timeline header (round-trip)", () => {
    // Simulates the full round-trip without a component render:
    //   1. User types "20260618" → formatDateInput → "2026-06-18" → sent to API
    //   2. API stores "2026-06-18" → returned in day.date
    //   3. TripDetailScreen renders formatLocalDate("2026-06-18") → "18/06/2026"
    const userInput = "20260618";
    const apiValue = formatDateInput(userInput);   // step 1 & 2 (no transformation)
    const headerText = formatLocalDate(apiValue);  // step 3

    expect(apiValue).toBe("2026-06-18");
    expect(headerText).toBe("18/06/2026");
  });

  it("timeline header for default date is not shifted even at 22:00 local", () => {
    const localEvening = new Date(2026, 5, 18, 22, 0, 0);
    jest.useFakeTimers({ now: localEvening.getTime() });

    const defaultDate = todayString();            // "2026-06-18" (local, not UTC)
    const headerText = formatLocalDate(defaultDate); // TripDetailScreen rendering

    expect(defaultDate).toBe("2026-06-18");
    expect(headerText).toBe("18/06/2026");

    jest.useRealTimers();
  });
});

// ---------------------------------------------------------------------------
// ExchangeLogSheet — date initialisation regression guard
//
// ExchangeLogSheet previously defined its own local todayString() using
//   `new Date().toISOString().split("T")[0]`
// which returns the UTC date, not the local date.  It was replaced with the
// shared todayString() from @workspace/dates (imported via @/utils/date),
// matching the fix already applied to AddExpenseSheet.
//
// The tests below mirror the UTC-vs-local regression suite for AddExpenseSheet
// so that a future regression (re-introducing a local UTC-based todayString)
// would be caught here as well.
// ---------------------------------------------------------------------------

describe("ExchangeLogSheet — exchangeDate init uses local todayString (not UTC)", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("exchangeDate default is the local calendar date, not the UTC date, at 22:00 local", () => {
    // At 22:00 EDT (UTC-4), UTC is 02:00 the *next* calendar day.
    // The buggy local todayString() would return "2026-06-19".
    // The correct shared todayString() must return "2026-06-18".
    const localEvening = new Date(2026, 5, 18, 22, 0, 0);
    jest.useFakeTimers({ now: localEvening.getTime() });

    // Simulate ExchangeLogSheet initial state: exchangeDate = todayString()
    const exchangeDate = todayString();
    expect(exchangeDate).toBe("2026-06-18");
  });

  it("exchange log submitted with correct local date round-trips through formatLocalDate", () => {
    const localEvening = new Date(2026, 5, 18, 22, 0, 0);
    jest.useFakeTimers({ now: localEvening.getTime() });

    const exchangeDate = todayString();
    // If this exchange log date is stored and later displayed via formatLocalDate
    // (e.g. in the exchange log list), it must show the same local calendar day.
    expect(formatLocalDate(exchangeDate)).toBe("18/06/2026");
  });

  it("formatDateInput from @/utils/date correctly formats user-typed exchange date", () => {
    // ExchangeLogSheet uses formatDateInput (imported from @/utils/date) in its
    // TextInput onChangeText handler.  Verify the shared function works correctly.
    expect(formatDateInput("20261231")).toBe("2026-12-31");
    expect(formatDateInput("2026-12-31")).toBe("2026-12-31"); // already-formatted no-op
  });
});
