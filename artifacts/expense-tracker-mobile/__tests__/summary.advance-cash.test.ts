/**
 * Unit tests for the advance-cash section visibility condition in TripSummaryScreen.
 *
 * The mobile summary screen renders the "ເງິນລ່ວງໜ້າ (Advance Cash)" card only when:
 *   summary.advanceCashRecords && summary.advanceCashRecords.length > 0
 *
 * Because @testing-library/react-native does not yet support the React 19
 * test renderer used by this project, this suite tests the exact visibility
 * condition as a pure function — the same technique used in the long-press
 * menu tests.  When the component condition changes, update shouldShowSection
 * to match.
 *
 * Covered:
 *  - Non-empty records array → section should be shown
 *  - Empty records array     → section should be hidden
 *  - null records            → section should be hidden
 *  - undefined records       → section should be hidden
 *  - Records with note field → note is truthy and rendered
 *  - Records with null note  → note is falsy and omitted
 */

// ---------------------------------------------------------------------------
// Replica of the TripSummaryScreen visibility condition
//
// Mirrors the JSX guard in app/(home)/trip/summary.tsx:
//   {summary.advanceCashRecords && summary.advanceCashRecords.length > 0 && (…)}
//
// Update this function if the component condition changes.
// ---------------------------------------------------------------------------

type AdvanceRecord = {
  id: number;
  givenByName: string | null;
  givenAt: string;
  amount: number;
  amountLak: number;
  currency: string;
  note: string | null;
};

function shouldShowSection(
  records: AdvanceRecord[] | null | undefined
): boolean {
  return !!(records && records.length > 0);
}

// ---------------------------------------------------------------------------
// Replica of the note-visibility condition
//
// Mirrors: {rec.note ? <Text …>{rec.note}</Text> : null}
// ---------------------------------------------------------------------------

function shouldShowNote(note: string | null | undefined): boolean {
  return !!note;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const LAK_RECORD: AdvanceRecord = {
  id: 1,
  givenByName: "Finance Manager",
  givenAt: "2024-01-15T00:00:00Z",
  amount: 5_000_000,
  amountLak: 5_000_000,
  currency: "LAK",
  note: "Travel advance",
};

const USD_RECORD: AdvanceRecord = {
  id: 2,
  givenByName: "Dept Head",
  givenAt: "2024-01-16T00:00:00Z",
  amount: 500,
  amountLak: 9_000_000,
  currency: "USD",
  note: null,
};

// ---------------------------------------------------------------------------
// Tests — section visibility
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — advance cash section visibility", () => {
  it("shows the section when advanceCashRecords has one entry", () => {
    expect(shouldShowSection([LAK_RECORD])).toBe(true);
  });

  it("shows the section when advanceCashRecords has multiple entries", () => {
    expect(shouldShowSection([LAK_RECORD, USD_RECORD])).toBe(true);
  });

  it("hides the section when advanceCashRecords is an empty array", () => {
    expect(shouldShowSection([])).toBe(false);
  });

  it("hides the section when advanceCashRecords is null", () => {
    expect(shouldShowSection(null)).toBe(false);
  });

  it("hides the section when advanceCashRecords is undefined", () => {
    expect(shouldShowSection(undefined)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests — note row visibility per record
// ---------------------------------------------------------------------------

describe("TripSummaryScreen — advance cash note row visibility", () => {
  it("shows the note row when the record has a non-empty note", () => {
    expect(shouldShowNote(LAK_RECORD.note)).toBe(true);
  });

  it("hides the note row when the record note is null", () => {
    expect(shouldShowNote(USD_RECORD.note)).toBe(false);
  });

  it("hides the note row when the record note is an empty string", () => {
    expect(shouldShowNote("")).toBe(false);
  });

  it("hides the note row when the record note is undefined", () => {
    expect(shouldShowNote(undefined)).toBe(false);
  });
});
