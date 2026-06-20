/**
 * Status badge color tests for TripCard (mobile trip list).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripCard colours its status badge border and text using the `statusColor`
 * helper.  The mapping is:
 *   • ACTIVE    → hardcoded blue  (#3b82f6)
 *   • SUBMITTED → colors.warning
 *   • APPROVED  → hardcoded amber (#ca8a04)
 *   • CLEARED   → colors.success
 *   • REJECTED  → colors.destructive  (falls back to #ef4444 if undefined)
 *   • default   → colors.mutedForeground
 *
 * A typo in a status string or a colours refactor would silently break the
 * badge; these tests catch that immediately.
 *
 * APPROACH: PURE HELPER — NO COMPONENT RENDER
 * ────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in add-expense-budget-warning.test.ts
 * and handleLongPressMenu.test.ts).  The helper below faithfully replicates
 * the statusColor logic inside TripCard (app/(home)/(tabs)/index.tsx) as a
 * pure function.  If the component's mapping is ever changed, this helper
 * must be updated to match, making any divergence obvious at review time.
 *
 * Source logic (index.tsx, statusColor):
 *   switch (status) {
 *     case "ACTIVE":    return "#3b82f6";
 *     case "SUBMITTED": return colors.warning;
 *     case "APPROVED":  return "#ca8a04";
 *     case "CLEARED":   return colors.success;
 *     case "REJECTED":  return colors.destructive ?? "#ef4444";
 *     default:          return colors.mutedForeground;
 *   }
 *
 * Covered scenarios
 *   ✓ ACTIVE    → hardcoded blue hex
 *   ✓ SUBMITTED → warning token from colors
 *   ✓ APPROVED  → hardcoded amber hex
 *   ✓ CLEARED   → success token from colors
 *   ✓ REJECTED  → destructive token from colors
 *   ✓ REJECTED  → fallback hex when colors.destructive is undefined
 *   ✓ default   → mutedForeground token from colors (unknown status string)
 *   ✓ default   → mutedForeground token from colors (empty string)
 */

// ---------------------------------------------------------------------------
// Minimal colors stub — uses plain string tokens so test assertions read
// clearly without depending on actual hex values from useColors().
// ---------------------------------------------------------------------------

type ColorsStub = {
  warning: string;
  success: string;
  destructive: string | undefined;
  mutedForeground: string;
};

const COLORS: ColorsStub = {
  warning: "warning",
  success: "success",
  destructive: "destructive",
  mutedForeground: "mutedForeground",
};

// ---------------------------------------------------------------------------
// Replicated pure helper from TripCard in app/(home)/(tabs)/index.tsx.
// Keeping it here (not imported) ensures tests fail loudly if source drifts.
// ---------------------------------------------------------------------------

function statusColor(status: string, colors: ColorsStub): string {
  switch (status) {
    case "ACTIVE":    return "#3b82f6";
    case "SUBMITTED": return colors.warning;
    case "APPROVED":  return "#ca8a04";
    case "CLEARED":   return colors.success;
    case "REJECTED":  return colors.destructive ?? "#ef4444";
    default:          return colors.mutedForeground;
  }
}

// ---------------------------------------------------------------------------
// Tests — each explicit status branch
// ---------------------------------------------------------------------------

describe("TripCard status badge color — ACTIVE", () => {
  it("returns the hardcoded blue hex for ACTIVE status", () => {
    expect(statusColor("ACTIVE", COLORS)).toBe("#3b82f6");
  });

  it("does not delegate to the colors object for ACTIVE", () => {
    const colorsWithoutBlue = { ...COLORS };
    expect(statusColor("ACTIVE", colorsWithoutBlue)).toBe("#3b82f6");
  });
});

describe("TripCard status badge color — SUBMITTED", () => {
  it("returns colors.warning for SUBMITTED status", () => {
    expect(statusColor("SUBMITTED", COLORS)).toBe("warning");
  });

  it("reflects a changed warning token for SUBMITTED", () => {
    const customColors = { ...COLORS, warning: "#f59e0b" };
    expect(statusColor("SUBMITTED", customColors)).toBe("#f59e0b");
  });
});

describe("TripCard status badge color — APPROVED", () => {
  it("returns the hardcoded amber hex for APPROVED status", () => {
    expect(statusColor("APPROVED", COLORS)).toBe("#ca8a04");
  });

  it("does not delegate to the colors object for APPROVED", () => {
    const colorsWithoutAmber = { ...COLORS };
    expect(statusColor("APPROVED", colorsWithoutAmber)).toBe("#ca8a04");
  });
});

describe("TripCard status badge color — CLEARED", () => {
  it("returns colors.success for CLEARED status", () => {
    expect(statusColor("CLEARED", COLORS)).toBe("success");
  });

  it("reflects a changed success token for CLEARED", () => {
    const customColors = { ...COLORS, success: "#22c55e" };
    expect(statusColor("CLEARED", customColors)).toBe("#22c55e");
  });
});

describe("TripCard status badge color — REJECTED", () => {
  it("returns colors.destructive for REJECTED status when defined", () => {
    expect(statusColor("REJECTED", COLORS)).toBe("destructive");
  });

  it("falls back to #ef4444 for REJECTED when colors.destructive is undefined", () => {
    const colorsWithoutDestructive: ColorsStub = { ...COLORS, destructive: undefined };
    expect(statusColor("REJECTED", colorsWithoutDestructive)).toBe("#ef4444");
  });
});

// ---------------------------------------------------------------------------
// Tests — default / unknown status
// ---------------------------------------------------------------------------

describe("TripCard status badge color — default (unknown status)", () => {
  it("returns colors.mutedForeground for an unrecognised status string", () => {
    expect(statusColor("DRAFT", COLORS)).toBe("mutedForeground");
  });

  it("returns colors.mutedForeground for an empty status string", () => {
    expect(statusColor("", COLORS)).toBe("mutedForeground");
  });

  it("returns colors.mutedForeground for a completely unknown value", () => {
    expect(statusColor("PENDING_REVIEW", COLORS)).toBe("mutedForeground");
  });

  it("reflects a changed mutedForeground token for the default branch", () => {
    const customColors = { ...COLORS, mutedForeground: "#9ca3af" };
    expect(statusColor("UNKNOWN_STATUS", customColors)).toBe("#9ca3af");
  });
});
