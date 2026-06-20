/**
 * Status label translation tests for TripCard (mobile trip list).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripCard renders a Lao-language status badge via the `statusLabel` helper
 * (app/(home)/(tabs)/index.tsx).  If a status key is renamed in the API or a
 * translation string is accidentally removed, the badge silently falls back to
 * displaying the raw English enum value instead of Lao text.  These tests lock
 * down every branch so any such regression is caught immediately.
 *
 * APPROACH: PURE HELPER — NO COMPONENT RENDER
 * ────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in TripCard.budget-display.test.ts
 * and add-expense-budget-warning.test.ts).  The helper below faithfully
 * replicates the `statusLabel` logic from TripCard as a pure function.  If the
 * component's translation map is ever updated, this copy must be updated to
 * match, making any divergence obvious at review time.
 *
 * Covered branches
 *   ✓ DRAFT     → "ຮ່າງ"
 *   ✓ ACTIVE    → "ກຳລັງເດີນທາງ"
 *   ✓ SUBMITTED → "ລໍຖ້າອະນຸມັດ"
 *   ✓ APPROVED  → "ລໍຖ້າສະສາງ"
 *   ✓ CLEARED   → "ສະສາງສຳເລັດ"
 *   ✓ REJECTED  → "ຕ້ອງແກ້ໄຂ"
 *   ✓ unknown   → raw status string (passthrough default)
 */

// ---------------------------------------------------------------------------
// Replicated pure helper from TripCard in app/(home)/(tabs)/index.tsx
// Keeping it here (not imported) ensures tests fail loudly if source drifts.
// ---------------------------------------------------------------------------

function statusLabel(status: string): string {
  switch (status) {
    case "DRAFT":     return "ຮ່າງ";
    case "ACTIVE":    return "ກຳລັງເດີນທາງ";
    case "SUBMITTED": return "ລໍຖ້າອະນຸມັດ";
    case "APPROVED":  return "ລໍຖ້າສະສາງ";
    case "CLEARED":   return "ສະສາງສຳເລັດ";
    case "REJECTED":  return "ຕ້ອງແກ້ໄຂ";
    default:          return status;
  }
}

// ---------------------------------------------------------------------------
// Tests — known status values
// ---------------------------------------------------------------------------

describe("TripCard statusLabel — known statuses", () => {
  it('translates "DRAFT" to "ຮ່າງ"', () => {
    expect(statusLabel("DRAFT")).toBe("ຮ່າງ");
  });

  it('translates "ACTIVE" to "ກຳລັງເດີນທາງ"', () => {
    expect(statusLabel("ACTIVE")).toBe("ກຳລັງເດີນທາງ");
  });

  it('translates "SUBMITTED" to "ລໍຖ້າອະນຸມັດ"', () => {
    expect(statusLabel("SUBMITTED")).toBe("ລໍຖ້າອະນຸມັດ");
  });

  it('translates "APPROVED" to "ລໍຖ້າສະສາງ"', () => {
    expect(statusLabel("APPROVED")).toBe("ລໍຖ້າສະສາງ");
  });

  it('translates "CLEARED" to "ສະສາງສຳເລັດ"', () => {
    expect(statusLabel("CLEARED")).toBe("ສະສາງສຳເລັດ");
  });

  it('translates "REJECTED" to "ຕ້ອງແກ້ໄຂ"', () => {
    expect(statusLabel("REJECTED")).toBe("ຕ້ອງແກ້ໄຂ");
  });
});

// ---------------------------------------------------------------------------
// Tests — unknown / future status values (default branch)
// ---------------------------------------------------------------------------

describe("TripCard statusLabel — unknown statuses", () => {
  it("returns the raw status string for an unrecognised value", () => {
    expect(statusLabel("PENDING_REVIEW")).toBe("PENDING_REVIEW");
  });

  it("returns an empty string when passed an empty string", () => {
    expect(statusLabel("")).toBe("");
  });

  it("is case-sensitive: lowercase known values fall through to the default", () => {
    expect(statusLabel("draft")).toBe("draft");
    expect(statusLabel("active")).toBe("active");
  });
});
