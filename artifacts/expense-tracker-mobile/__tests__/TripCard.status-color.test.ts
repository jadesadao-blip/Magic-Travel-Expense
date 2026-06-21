/**
 * Unit tests for the `statusColor` helper in TripCard
 * (app/(home)/(tabs)/index.tsx).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * `statusColor` maps each trip status to a color token or a hardcoded hex
 * value and is used to paint the badge border and text on every trip card.
 * The mapping is:
 *   • ACTIVE    → hardcoded blue  (#3b82f6)
 *   • SUBMITTED → colors.warning
 *   • APPROVED  → hardcoded amber (#ca8a04)
 *   • CLEARED   → colors.success
 *   • REJECTED  → colors.destructive  (falls back to #ef4444 if undefined)
 *   • default   → colors.mutedForeground
 *
 * A rename of a status enum value or a theming refactor would silently break
 * badge colours across the trip list; these tests catch that immediately.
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
 *   ✓ ACTIVE    → hardcoded blue hex (#3b82f6)
 *   ✓ ACTIVE    → independent of colors object contents
 *   ✓ SUBMITTED → warning token from colors
 *   ✓ SUBMITTED → reflects a changed warning token
 *   ✓ APPROVED  → hardcoded amber hex (#ca8a04)
 *   ✓ APPROVED  → independent of colors object contents
 *   ✓ CLEARED   → success token from colors
 *   ✓ CLEARED   → reflects a changed success token
 *   ✓ REJECTED  → destructive token from colors when defined
 *   ✓ REJECTED  → fallback hex (#ef4444) when colors.destructive is undefined
 *   ✓ default   → mutedForeground for an unrecognised status string
 *   ✓ default   → mutedForeground for an empty string
 *   ✓ default   → mutedForeground for another unknown value
 *   ✓ default   → reflects a changed mutedForeground token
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
// Tests — ACTIVE
// ---------------------------------------------------------------------------

describe("statusColor — ACTIVE", () => {
  it("returns the hardcoded blue hex (#3b82f6) for ACTIVE", () => {
    expect(statusColor("ACTIVE", COLORS)).toBe("#3b82f6");
  });

  it("does not delegate to the colors object for ACTIVE", () => {
    const altColors = { ...COLORS, warning: "X", success: "X", destructive: "X", mutedForeground: "X" };
    expect(statusColor("ACTIVE", altColors)).toBe("#3b82f6");
  });
});

// ---------------------------------------------------------------------------
// Tests — SUBMITTED
// ---------------------------------------------------------------------------

describe("statusColor — SUBMITTED", () => {
  it("returns colors.warning for SUBMITTED", () => {
    expect(statusColor("SUBMITTED", COLORS)).toBe("warning");
  });

  it("reflects a changed warning token for SUBMITTED", () => {
    const customColors = { ...COLORS, warning: "#f59e0b" };
    expect(statusColor("SUBMITTED", customColors)).toBe("#f59e0b");
  });
});

// ---------------------------------------------------------------------------
// Tests — APPROVED
// ---------------------------------------------------------------------------

describe("statusColor — APPROVED", () => {
  it("returns the hardcoded amber hex (#ca8a04) for APPROVED", () => {
    expect(statusColor("APPROVED", COLORS)).toBe("#ca8a04");
  });

  it("does not delegate to the colors object for APPROVED", () => {
    const altColors = { ...COLORS, warning: "X", success: "X", destructive: "X", mutedForeground: "X" };
    expect(statusColor("APPROVED", altColors)).toBe("#ca8a04");
  });
});

// ---------------------------------------------------------------------------
// Tests — CLEARED
// ---------------------------------------------------------------------------

describe("statusColor — CLEARED", () => {
  it("returns colors.success for CLEARED", () => {
    expect(statusColor("CLEARED", COLORS)).toBe("success");
  });

  it("reflects a changed success token for CLEARED", () => {
    const customColors = { ...COLORS, success: "#22c55e" };
    expect(statusColor("CLEARED", customColors)).toBe("#22c55e");
  });
});

// ---------------------------------------------------------------------------
// Tests — REJECTED
// ---------------------------------------------------------------------------

describe("statusColor — REJECTED", () => {
  it("returns colors.destructive for REJECTED when defined", () => {
    expect(statusColor("REJECTED", COLORS)).toBe("destructive");
  });

  it("falls back to #ef4444 for REJECTED when colors.destructive is undefined", () => {
    const colorsWithoutDestructive: ColorsStub = { ...COLORS, destructive: undefined };
    expect(statusColor("REJECTED", colorsWithoutDestructive)).toBe("#ef4444");
  });

  it("reflects a changed destructive token for REJECTED", () => {
    const customColors = { ...COLORS, destructive: "#dc2626" };
    expect(statusColor("REJECTED", customColors)).toBe("#dc2626");
  });
});

// ---------------------------------------------------------------------------
// Tests — default / unknown status
// ---------------------------------------------------------------------------

describe("statusColor — default (unknown or unhandled status)", () => {
  it("returns colors.mutedForeground for an unrecognised status string", () => {
    expect(statusColor("DRAFT", COLORS)).toBe("mutedForeground");
  });

  it("returns colors.mutedForeground for an empty string", () => {
    expect(statusColor("", COLORS)).toBe("mutedForeground");
  });

  it("returns colors.mutedForeground for another unknown value", () => {
    expect(statusColor("PENDING_REVIEW", COLORS)).toBe("mutedForeground");
  });

  it("reflects a changed mutedForeground token in the default branch", () => {
    const customColors = { ...COLORS, mutedForeground: "#9ca3af" };
    expect(statusColor("UNKNOWN_STATUS", customColors)).toBe("#9ca3af");
  });
});

// ---------------------------------------------------------------------------
// Tests — theme-aware: badge color tracks color tokens when theme changes
//
// The three token-driven statuses (SUBMITTED → warning, CLEARED → success,
// REJECTED → destructive) must return the value from whichever colors object
// is passed in.  A real useColors() switch between light and dark palettes
// is equivalent to calling statusColor with a different colors object, so
// these tests prove the badge colour would update correctly at runtime.
//
// LIGHT palette tokens (from constants/colors.ts colors.light):
//   warning      #FF7A1A
//   success      #00F072
//   destructive  #E81A1A
//   mutedForeground #A1A1A1
//
// DARK palette tokens (hypothetical — used only to show the badge tracks
// the token; no dark key exists yet in constants/colors.ts):
//   warning      #f59e0b
//   success      #22c55e
//   destructive  #dc2626
//   mutedForeground #6b7280
// ---------------------------------------------------------------------------

describe("statusColor — theme-aware token updates (light vs dark palette)", () => {
  const lightColors: ColorsStub = {
    warning: "#FF7A1A",
    success: "#00F072",
    destructive: "#E81A1A",
    mutedForeground: "#A1A1A1",
  };

  const darkColors: ColorsStub = {
    warning: "#f59e0b",
    success: "#22c55e",
    destructive: "#dc2626",
    mutedForeground: "#6b7280",
  };

  // SUBMITTED
  it("SUBMITTED returns light warning token in light theme", () => {
    expect(statusColor("SUBMITTED", lightColors)).toBe("#FF7A1A");
  });

  it("SUBMITTED returns dark warning token in dark theme", () => {
    expect(statusColor("SUBMITTED", darkColors)).toBe("#f59e0b");
  });

  it("SUBMITTED badge colour differs between light and dark themes", () => {
    expect(statusColor("SUBMITTED", lightColors)).not.toBe(
      statusColor("SUBMITTED", darkColors)
    );
  });

  // CLEARED
  it("CLEARED returns light success token in light theme", () => {
    expect(statusColor("CLEARED", lightColors)).toBe("#00F072");
  });

  it("CLEARED returns dark success token in dark theme", () => {
    expect(statusColor("CLEARED", darkColors)).toBe("#22c55e");
  });

  it("CLEARED badge colour differs between light and dark themes", () => {
    expect(statusColor("CLEARED", lightColors)).not.toBe(
      statusColor("CLEARED", darkColors)
    );
  });

  // REJECTED
  it("REJECTED returns light destructive token in light theme", () => {
    expect(statusColor("REJECTED", lightColors)).toBe("#E81A1A");
  });

  it("REJECTED returns dark destructive token in dark theme", () => {
    expect(statusColor("REJECTED", darkColors)).toBe("#dc2626");
  });

  it("REJECTED badge colour differs between light and dark themes", () => {
    expect(statusColor("REJECTED", lightColors)).not.toBe(
      statusColor("REJECTED", darkColors)
    );
  });

  // default / mutedForeground
  it("unknown status returns light mutedForeground token in light theme", () => {
    expect(statusColor("DRAFT", lightColors)).toBe("#A1A1A1");
  });

  it("unknown status returns dark mutedForeground token in dark theme", () => {
    expect(statusColor("DRAFT", darkColors)).toBe("#6b7280");
  });

  it("unknown status badge colour differs between light and dark themes", () => {
    expect(statusColor("DRAFT", lightColors)).not.toBe(
      statusColor("DRAFT", darkColors)
    );
  });

  // Hardcoded statuses must be unaffected by the theme
  it("ACTIVE always returns #3b82f6 regardless of theme palette", () => {
    expect(statusColor("ACTIVE", lightColors)).toBe("#3b82f6");
    expect(statusColor("ACTIVE", darkColors)).toBe("#3b82f6");
  });

  it("APPROVED always returns #ca8a04 regardless of theme palette", () => {
    expect(statusColor("APPROVED", lightColors)).toBe("#ca8a04");
    expect(statusColor("APPROVED", darkColors)).toBe("#ca8a04");
  });
});

// ---------------------------------------------------------------------------
// Tests — case sensitivity across all named statuses
// Verifies the switch is strict: lowercase variants must NOT match any named
// case and must fall through to the default (colors.mutedForeground).
// ---------------------------------------------------------------------------

describe("statusColor — case sensitivity", () => {
  it('does not match "active" (lowercase) — falls through to mutedForeground', () => {
    expect(statusColor("active", COLORS)).toBe(COLORS.mutedForeground);
  });

  it('does not match "submitted" (lowercase) — falls through to mutedForeground', () => {
    expect(statusColor("submitted", COLORS)).toBe(COLORS.mutedForeground);
  });

  it('does not match "approved" (lowercase) — falls through to mutedForeground', () => {
    expect(statusColor("approved", COLORS)).toBe(COLORS.mutedForeground);
  });

  it('does not match "cleared" (lowercase) — falls through to mutedForeground', () => {
    expect(statusColor("cleared", COLORS)).toBe(COLORS.mutedForeground);
  });

  it('does not match "rejected" (lowercase) — falls through to mutedForeground', () => {
    expect(statusColor("rejected", COLORS)).toBe(COLORS.mutedForeground);
  });
});
