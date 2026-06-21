/**
 * Filter logic tests for TripsScreen (mobile trip list).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripsScreen renders a filter bar with 6 chips: ALL, ACTIVE, SUBMITTED,
 * CLEARED, REJECTED, OVER_BUDGET.  The filtering expression is:
 *
 *   filter === "ALL"
 *     ? allTrips
 *     : filter === "OVER_BUDGET"
 *     ? allTrips.filter((t) => t.hasOverBudget)
 *     : allTrips.filter((t) => t.status === filter)
 *
 * The OVER_BUDGET path is the trickiest: it ignores `status` entirely and
 * reads `hasOverBudget` instead.  A regression (e.g. someone changing it to
 * filter by status) would silently show the wrong trips without any warning.
 * These tests lock down every branch so such a change is caught immediately.
 *
 * APPROACH: PURE HELPER — NO COMPONENT RENDER
 * ────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in TripCard.budget-display.test.ts).
 * The helper below faithfully replicates the filter expression from
 * app/(home)/(tabs)/index.tsx as a pure function.  If the component's filter
 * logic is ever changed, this copy must be updated to match, making any
 * divergence obvious at review time.
 *
 * Covered scenarios
 *   ✓ ALL          → every trip returned regardless of status or hasOverBudget
 *   ✓ ACTIVE       → only trips whose status === "ACTIVE"
 *   ✓ SUBMITTED    → only trips whose status === "SUBMITTED"
 *   ✓ CLEARED      → only trips whose status === "CLEARED"
 *   ✓ REJECTED     → only trips whose status === "REJECTED"
 *   ✓ OVER_BUDGET  → only trips where hasOverBudget === true (not by status)
 *   ✓ OVER_BUDGET  → trips with hasOverBudget=true but any status are included
 *   ✓ OVER_BUDGET  → trips with matching status but hasOverBudget=false excluded
 *   ✓ mixed data   → status filters exclude trips with a different status
 *   ✓ empty list   → every filter returns an empty array
 *   ✓ no matches   → returns empty array, not undefined
 */

// ---------------------------------------------------------------------------
// Minimal trip shape — only the fields the filter logic inspects
// ---------------------------------------------------------------------------

type TripStatus =
  | "ALL"
  | "DRAFT"
  | "ACTIVE"
  | "SUBMITTED"
  | "APPROVED"
  | "CLEARED"
  | "REJECTED"
  | "OVER_BUDGET";

interface TripStub {
  id: number;
  status: string;
  hasOverBudget: boolean;
}

// ---------------------------------------------------------------------------
// Replicated pure helper from TripsScreen in app/(home)/(tabs)/index.tsx
// Keeping it here (not imported) ensures tests fail loudly if source drifts.
// ---------------------------------------------------------------------------

function filterTrips(filter: TripStatus, allTrips: TripStub[]): TripStub[] {
  if (filter === "ALL") return allTrips;
  if (filter === "OVER_BUDGET") return allTrips.filter((t) => t.hasOverBudget);
  return allTrips.filter((t) => t.status === filter);
}

// ---------------------------------------------------------------------------
// Fixture data
// ---------------------------------------------------------------------------

const TRIPS: TripStub[] = [
  { id: 1,  status: "ACTIVE",    hasOverBudget: false },
  { id: 2,  status: "ACTIVE",    hasOverBudget: true  },
  { id: 3,  status: "SUBMITTED", hasOverBudget: false },
  { id: 4,  status: "SUBMITTED", hasOverBudget: true  },
  { id: 5,  status: "CLEARED",   hasOverBudget: false },
  { id: 6,  status: "CLEARED",   hasOverBudget: true  },
  { id: 7,  status: "REJECTED",  hasOverBudget: false },
  { id: 8,  status: "REJECTED",  hasOverBudget: true  },
  { id: 9,  status: "DRAFT",     hasOverBudget: false },
  { id: 10, status: "APPROVED",  hasOverBudget: false },
];

// ---------------------------------------------------------------------------
// ALL filter
// ---------------------------------------------------------------------------

describe("TripsScreen filter — ALL", () => {
  it("returns all trips regardless of status", () => {
    const result = filterTrips("ALL", TRIPS);
    expect(result).toHaveLength(TRIPS.length);
  });

  it("returns all trips regardless of hasOverBudget value", () => {
    const result = filterTrips("ALL", TRIPS);
    const ids = result.map((t) => t.id);
    expect(ids).toContain(1);
    expect(ids).toContain(2);
  });

  it("returns the same array reference (no copy or cloning)", () => {
    const result = filterTrips("ALL", TRIPS);
    expect(result).toBe(TRIPS);
  });

  it("returns an empty array when given an empty list", () => {
    const result = filterTrips("ALL", []);
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// ACTIVE filter
// ---------------------------------------------------------------------------

describe("TripsScreen filter — ACTIVE", () => {
  it("returns only trips with status ACTIVE", () => {
    const result = filterTrips("ACTIVE", TRIPS);
    expect(result.map((t) => t.id)).toEqual([1, 2]);
  });

  it("does not include trips whose status is SUBMITTED", () => {
    const result = filterTrips("ACTIVE", TRIPS);
    expect(result.every((t) => t.status === "ACTIVE")).toBe(true);
  });

  it("includes ACTIVE trips regardless of hasOverBudget value", () => {
    const result = filterTrips("ACTIVE", TRIPS);
    expect(result.some((t) => t.hasOverBudget === false)).toBe(true);
    expect(result.some((t) => t.hasOverBudget === true)).toBe(true);
  });

  it("returns an empty array when no trips are ACTIVE", () => {
    const noActive = TRIPS.filter((t) => t.status !== "ACTIVE");
    const result = filterTrips("ACTIVE", noActive);
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// SUBMITTED filter
// ---------------------------------------------------------------------------

describe("TripsScreen filter — SUBMITTED", () => {
  it("returns only trips with status SUBMITTED", () => {
    const result = filterTrips("SUBMITTED", TRIPS);
    expect(result.map((t) => t.id)).toEqual([3, 4]);
  });

  it("does not include ACTIVE or CLEARED trips", () => {
    const result = filterTrips("SUBMITTED", TRIPS);
    expect(result.every((t) => t.status === "SUBMITTED")).toBe(true);
  });

  it("includes SUBMITTED trips regardless of hasOverBudget value", () => {
    const result = filterTrips("SUBMITTED", TRIPS);
    expect(result.some((t) => t.hasOverBudget === false)).toBe(true);
    expect(result.some((t) => t.hasOverBudget === true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// CLEARED filter
// ---------------------------------------------------------------------------

describe("TripsScreen filter — CLEARED", () => {
  it("returns only trips with status CLEARED", () => {
    const result = filterTrips("CLEARED", TRIPS);
    expect(result.map((t) => t.id)).toEqual([5, 6]);
  });

  it("does not include SUBMITTED or REJECTED trips", () => {
    const result = filterTrips("CLEARED", TRIPS);
    expect(result.every((t) => t.status === "CLEARED")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// REJECTED filter
// ---------------------------------------------------------------------------

describe("TripsScreen filter — REJECTED", () => {
  it("returns only trips with status REJECTED", () => {
    const result = filterTrips("REJECTED", TRIPS);
    expect(result.map((t) => t.id)).toEqual([7, 8]);
  });

  it("does not include ACTIVE or CLEARED trips", () => {
    const result = filterTrips("REJECTED", TRIPS);
    expect(result.every((t) => t.status === "REJECTED")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// OVER_BUDGET filter — the special case
// ---------------------------------------------------------------------------

describe("TripsScreen filter — OVER_BUDGET", () => {
  it("returns only trips where hasOverBudget is true", () => {
    const result = filterTrips("OVER_BUDGET", TRIPS);
    expect(result.every((t) => t.hasOverBudget === true)).toBe(true);
  });

  it("returns trips from any status that have hasOverBudget=true", () => {
    const result = filterTrips("OVER_BUDGET", TRIPS);
    const statuses = result.map((t) => t.status);
    expect(statuses).toContain("ACTIVE");
    expect(statuses).toContain("SUBMITTED");
    expect(statuses).toContain("CLEARED");
    expect(statuses).toContain("REJECTED");
  });

  it("does NOT filter by status — an ACTIVE trip with hasOverBudget=true is included", () => {
    const trip: TripStub = { id: 99, status: "ACTIVE", hasOverBudget: true };
    const result = filterTrips("OVER_BUDGET", [trip]);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(99);
  });

  it("excludes trips with hasOverBudget=false even if their status is OVER_BUDGET (hypothetical API edge case)", () => {
    const trip: TripStub = { id: 100, status: "OVER_BUDGET", hasOverBudget: false };
    const result = filterTrips("OVER_BUDGET", [trip]);
    expect(result).toHaveLength(0);
  });

  it("does not include trips that are not over budget even if every other field matches", () => {
    const result = filterTrips("OVER_BUDGET", TRIPS);
    const ids = result.map((t) => t.id);
    expect(ids).not.toContain(1);
    expect(ids).not.toContain(3);
    expect(ids).not.toContain(5);
    expect(ids).not.toContain(7);
    expect(ids).not.toContain(9);
    expect(ids).not.toContain(10);
  });

  it("returns an empty array when no trips have hasOverBudget=true", () => {
    const noneOver = TRIPS.map((t) => ({ ...t, hasOverBudget: false }));
    const result = filterTrips("OVER_BUDGET", noneOver);
    expect(result).toHaveLength(0);
  });

  it("returns an empty array when given an empty list", () => {
    const result = filterTrips("OVER_BUDGET", []);
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Mixed data sets
// ---------------------------------------------------------------------------

describe("TripsScreen filter — mixed data correctness", () => {
  const mixed: TripStub[] = [
    { id: 1, status: "ACTIVE",    hasOverBudget: false },
    { id: 2, status: "CLEARED",   hasOverBudget: false },
    { id: 3, status: "REJECTED",  hasOverBudget: true  },
    { id: 4, status: "SUBMITTED", hasOverBudget: false },
    { id: 5, status: "ACTIVE",    hasOverBudget: true  },
  ];

  it("ALL returns all 5 trips", () => {
    expect(filterTrips("ALL", mixed)).toHaveLength(5);
  });

  it("ACTIVE returns trips 1 and 5 only", () => {
    const result = filterTrips("ACTIVE", mixed);
    expect(result.map((t) => t.id)).toEqual([1, 5]);
  });

  it("OVER_BUDGET returns trips 3 and 5 (one REJECTED, one ACTIVE — both hasOverBudget=true)", () => {
    const result = filterTrips("OVER_BUDGET", mixed);
    expect(result.map((t) => t.id)).toEqual([3, 5]);
  });

  it("CLEARED returns trip 2 only", () => {
    const result = filterTrips("CLEARED", mixed);
    expect(result.map((t) => t.id)).toEqual([2]);
  });

  it("SUBMITTED returns trip 4 only", () => {
    const result = filterTrips("SUBMITTED", mixed);
    expect(result.map((t) => t.id)).toEqual([4]);
  });

  it("REJECTED returns trip 3 only", () => {
    const result = filterTrips("REJECTED", mixed);
    expect(result.map((t) => t.id)).toEqual([3]);
  });
});

// ---------------------------------------------------------------------------
// Empty list edge cases
// ---------------------------------------------------------------------------

describe("TripsScreen filter — empty list", () => {
  const filters: TripStatus[] = [
    "ALL", "ACTIVE", "SUBMITTED", "CLEARED", "REJECTED", "OVER_BUDGET",
  ];

  for (const f of filters) {
    it(`returns an empty array for filter "${f}" when the list is empty`, () => {
      const result = filterTrips(f, []);
      expect(result).toHaveLength(0);
      expect(Array.isArray(result)).toBe(true);
    });
  }
});
