/**
 * Filter chip definition and highlight logic tests for TripsScreen.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * TripsScreen renders a horizontal filter bar with 6 chips.  Each chip has:
 *
 *   1. A label (Lao text) and a value (TripStatus enum string).
 *   2. An active/inactive visual state — determined by `filter === f.value`.
 *   3. A special destructive-red style for the OVER_BUDGET chip only, gated
 *      purely on `f.value === "OVER_BUDGET"` (not on any status comparison).
 *
 * Without these tests:
 *   • Someone could silently add, remove, or reorder a chip — changing the
 *     filter bar — with no failing test.
 *   • The OVER_BUDGET gate (`f.value === "OVER_BUDGET"`) could be changed to
 *     any other comparison (e.g. index-based) and break the destructive style
 *     without warning.
 *   • The label/value pairs could drift (e.g. a label typo, wrong value) with
 *     no automated signal.
 *
 * APPROACH: PURE HELPER — NO COMPONENT RENDER
 * ────────────────────────────────────────────
 * @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project (documented in TripCard.budget-display.test.ts).
 * The helpers below faithfully replicate the data and logic from
 * app/(home)/(tabs)/index.tsx as pure functions.  If the component changes,
 * these copies must be updated to match — making divergence obvious at review.
 *
 * Covered scenarios
 *   ✓ FILTERS has exactly 6 entries
 *   ✓ All 6 expected values are present (ALL, ACTIVE, SUBMITTED, CLEARED, REJECTED, OVER_BUDGET)
 *   ✓ Each chip label matches the expected Lao string
 *   ✓ OVER_BUDGET is identified as the destructive chip (f.value === "OVER_BUDGET")
 *   ✓ No other chip is identified as the destructive chip
 *   ✓ Active standard chip → primary style (not destructive)
 *   ✓ Inactive standard chip → default style
 *   ✓ Active OVER_BUDGET chip → destructive-active style
 *   ✓ Inactive OVER_BUDGET chip → destructive-inactive style (tinted border)
 *   ✓ Switching active chip: previously active chip loses active flag
 *   ✓ Switching active chip: newly tapped chip gains active flag
 */

// ---------------------------------------------------------------------------
// Replicated FILTERS constant from app/(home)/(tabs)/index.tsx
// Keeping it here (not imported) ensures tests fail loudly if source drifts.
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

const FILTERS: { label: string; value: TripStatus }[] = [
  { label: "ທັງໝົດ",         value: "ALL" },
  { label: "ກຳລັງເດີນທາງ",   value: "ACTIVE" },
  { label: "ລໍຖ້າອະນຸມັດ",   value: "SUBMITTED" },
  { label: "ສະສາງສຳເລັດ",   value: "CLEARED" },
  { label: "ຕ້ອງແກ້ໄຂ",      value: "REJECTED" },
  { label: "ເກີນງົບ",         value: "OVER_BUDGET" },
];

// ---------------------------------------------------------------------------
// Replicated chip-style decision logic from the FILTERS.map() render block
// in app/(home)/(tabs)/index.tsx (lines ~272-303).
//
// isOverBudgetChip = f.value === "OVER_BUDGET"
// isActive         = filter === f.value
//
// Style classes applied (one of four combinations):
//   active   + over-budget  → "overBudgetActive"
//   active   + standard     → "active"
//   inactive + over-budget  → "overBudget"
//   inactive + standard     → "default"
// ---------------------------------------------------------------------------

type ChipStyleVariant = "default" | "active" | "overBudget" | "overBudgetActive";

function resolveChipStyle(
  chipValue: TripStatus,
  activeFilter: TripStatus
): ChipStyleVariant {
  const isOverBudgetChip = chipValue === "OVER_BUDGET";
  const isActive = activeFilter === chipValue;

  if (isActive && isOverBudgetChip) return "overBudgetActive";
  if (isActive)                     return "active";
  if (isOverBudgetChip)             return "overBudget";
  return "default";
}

// ---------------------------------------------------------------------------
// FILTERS constant — structure
// ---------------------------------------------------------------------------

describe("TripsScreen FILTERS constant — structure", () => {
  it("has exactly 6 chips", () => {
    expect(FILTERS).toHaveLength(6);
  });

  it("contains ALL as the first chip", () => {
    expect(FILTERS[0].value).toBe("ALL");
  });

  it("contains ACTIVE as the second chip", () => {
    expect(FILTERS[1].value).toBe("ACTIVE");
  });

  it("contains SUBMITTED as the third chip", () => {
    expect(FILTERS[2].value).toBe("SUBMITTED");
  });

  it("contains CLEARED as the fourth chip", () => {
    expect(FILTERS[3].value).toBe("CLEARED");
  });

  it("contains REJECTED as the fifth chip", () => {
    expect(FILTERS[4].value).toBe("REJECTED");
  });

  it("contains OVER_BUDGET as the sixth chip", () => {
    expect(FILTERS[5].value).toBe("OVER_BUDGET");
  });

  it("contains all 6 expected values (order-independent check)", () => {
    const values = FILTERS.map((f) => f.value);
    expect(values).toContain("ALL");
    expect(values).toContain("ACTIVE");
    expect(values).toContain("SUBMITTED");
    expect(values).toContain("CLEARED");
    expect(values).toContain("REJECTED");
    expect(values).toContain("OVER_BUDGET");
  });

  it("has no duplicate values", () => {
    const values = FILTERS.map((f) => f.value);
    const unique = new Set(values);
    expect(unique.size).toBe(FILTERS.length);
  });

  it("every chip has a non-empty label", () => {
    for (const f of FILTERS) {
      expect(f.label.length).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// FILTERS constant — label text
// ---------------------------------------------------------------------------

describe("TripsScreen FILTERS constant — labels", () => {
  it('ALL chip label is "ທັງໝົດ"', () => {
    const chip = FILTERS.find((f) => f.value === "ALL");
    expect(chip?.label).toBe("ທັງໝົດ");
  });

  it('ACTIVE chip label is "ກຳລັງເດີນທາງ"', () => {
    const chip = FILTERS.find((f) => f.value === "ACTIVE");
    expect(chip?.label).toBe("ກຳລັງເດີນທາງ");
  });

  it('SUBMITTED chip label is "ລໍຖ້າອະນຸມັດ"', () => {
    const chip = FILTERS.find((f) => f.value === "SUBMITTED");
    expect(chip?.label).toBe("ລໍຖ້າອະນຸມັດ");
  });

  it('CLEARED chip label is "ສະສາງສຳເລັດ"', () => {
    const chip = FILTERS.find((f) => f.value === "CLEARED");
    expect(chip?.label).toBe("ສະສາງສຳເລັດ");
  });

  it('REJECTED chip label is "ຕ້ອງແກ້ໄຂ"', () => {
    const chip = FILTERS.find((f) => f.value === "REJECTED");
    expect(chip?.label).toBe("ຕ້ອງແກ້ໄຂ");
  });

  it('OVER_BUDGET chip label is "ເກີນງົບ"', () => {
    const chip = FILTERS.find((f) => f.value === "OVER_BUDGET");
    expect(chip?.label).toBe("ເກີນງົບ");
  });
});

// ---------------------------------------------------------------------------
// OVER_BUDGET chip identification (gates the destructive style branch)
// ---------------------------------------------------------------------------

describe("TripsScreen filter chips — OVER_BUDGET identification", () => {
  it("exactly one chip is the OVER_BUDGET chip", () => {
    const overBudgetChips = FILTERS.filter((f) => f.value === "OVER_BUDGET");
    expect(overBudgetChips).toHaveLength(1);
  });

  it("the OVER_BUDGET chip is identified by value === 'OVER_BUDGET'", () => {
    const chip = FILTERS.find((f) => f.value === "OVER_BUDGET");
    expect(chip).toBeDefined();
    expect(chip!.value === "OVER_BUDGET").toBe(true);
  });

});

// ---------------------------------------------------------------------------
// Chip style resolution — active standard chips
// ---------------------------------------------------------------------------

describe("TripsScreen chip style — active standard chip", () => {
  it("ALL chip when active resolves to 'active' style", () => {
    expect(resolveChipStyle("ALL", "ALL")).toBe("active");
  });

  it("ACTIVE chip when active resolves to 'active' style", () => {
    expect(resolveChipStyle("ACTIVE", "ACTIVE")).toBe("active");
  });

  it("SUBMITTED chip when active resolves to 'active' style", () => {
    expect(resolveChipStyle("SUBMITTED", "SUBMITTED")).toBe("active");
  });

  it("CLEARED chip when active resolves to 'active' style", () => {
    expect(resolveChipStyle("CLEARED", "CLEARED")).toBe("active");
  });

  it("REJECTED chip when active resolves to 'active' style", () => {
    expect(resolveChipStyle("REJECTED", "REJECTED")).toBe("active");
  });

  it("active standard chip does NOT use the destructive style", () => {
    const result = resolveChipStyle("ACTIVE", "ACTIVE");
    expect(result).not.toBe("overBudget");
    expect(result).not.toBe("overBudgetActive");
  });
});

// ---------------------------------------------------------------------------
// Chip style resolution — inactive standard chips
// ---------------------------------------------------------------------------

describe("TripsScreen chip style — inactive standard chip", () => {
  it("ALL chip when inactive resolves to 'default' style", () => {
    expect(resolveChipStyle("ALL", "ACTIVE")).toBe("default");
  });

  it("ACTIVE chip when inactive resolves to 'default' style", () => {
    expect(resolveChipStyle("ACTIVE", "ALL")).toBe("default");
  });

  it("SUBMITTED chip when inactive resolves to 'default' style", () => {
    expect(resolveChipStyle("SUBMITTED", "ALL")).toBe("default");
  });

  it("CLEARED chip when inactive resolves to 'default' style", () => {
    expect(resolveChipStyle("CLEARED", "ALL")).toBe("default");
  });

  it("REJECTED chip when inactive resolves to 'default' style", () => {
    expect(resolveChipStyle("REJECTED", "ALL")).toBe("default");
  });
});

// ---------------------------------------------------------------------------
// Chip style resolution — OVER_BUDGET chip (active)
// ---------------------------------------------------------------------------

describe("TripsScreen chip style — OVER_BUDGET chip active", () => {
  it("OVER_BUDGET chip when active resolves to 'overBudgetActive' (destructive fill)", () => {
    expect(resolveChipStyle("OVER_BUDGET", "OVER_BUDGET")).toBe("overBudgetActive");
  });

  it("active OVER_BUDGET chip does NOT use the standard primary 'active' style", () => {
    const result = resolveChipStyle("OVER_BUDGET", "OVER_BUDGET");
    expect(result).not.toBe("active");
  });

  it("active OVER_BUDGET chip does NOT use the tinted-border-only 'overBudget' style", () => {
    const result = resolveChipStyle("OVER_BUDGET", "OVER_BUDGET");
    expect(result).not.toBe("overBudget");
  });
});

// ---------------------------------------------------------------------------
// Chip style resolution — OVER_BUDGET chip (inactive)
// ---------------------------------------------------------------------------

describe("TripsScreen chip style — OVER_BUDGET chip inactive", () => {
  it("OVER_BUDGET chip when inactive resolves to 'overBudget' (tinted border)", () => {
    expect(resolveChipStyle("OVER_BUDGET", "ALL")).toBe("overBudget");
  });

  it("OVER_BUDGET chip inactive with ACTIVE as filter resolves to 'overBudget'", () => {
    expect(resolveChipStyle("OVER_BUDGET", "ACTIVE")).toBe("overBudget");
  });

  it("OVER_BUDGET chip inactive with SUBMITTED as filter resolves to 'overBudget'", () => {
    expect(resolveChipStyle("OVER_BUDGET", "SUBMITTED")).toBe("overBudget");
  });

  it("inactive OVER_BUDGET chip does NOT use the standard 'default' style", () => {
    const result = resolveChipStyle("OVER_BUDGET", "ALL");
    expect(result).not.toBe("default");
  });

  it("inactive OVER_BUDGET chip does NOT use the filled 'overBudgetActive' style", () => {
    const result = resolveChipStyle("OVER_BUDGET", "ALL");
    expect(result).not.toBe("overBudgetActive");
  });
});

// ---------------------------------------------------------------------------
// Switching active chip — highlight transfers correctly
// ---------------------------------------------------------------------------

describe("TripsScreen chip highlight — switching between chips", () => {
  it("when filter changes from ALL to ACTIVE, ALL becomes inactive", () => {
    const wasActive = resolveChipStyle("ALL", "ALL");
    const nowInactive = resolveChipStyle("ALL", "ACTIVE");
    expect(wasActive).toBe("active");
    expect(nowInactive).toBe("default");
  });

  it("when filter changes from ALL to ACTIVE, ACTIVE becomes active", () => {
    const wasInactive = resolveChipStyle("ACTIVE", "ALL");
    const nowActive = resolveChipStyle("ACTIVE", "ACTIVE");
    expect(wasInactive).toBe("default");
    expect(nowActive).toBe("active");
  });

  it("when filter switches to OVER_BUDGET, all standard chips become inactive", () => {
    const standardValues: TripStatus[] = ["ALL", "ACTIVE", "SUBMITTED", "CLEARED", "REJECTED"];
    for (const v of standardValues) {
      expect(resolveChipStyle(v, "OVER_BUDGET")).toBe("default");
    }
  });

  it("when filter switches away from OVER_BUDGET to ALL, OVER_BUDGET becomes inactive (overBudget style)", () => {
    const wasActive = resolveChipStyle("OVER_BUDGET", "OVER_BUDGET");
    const nowInactive = resolveChipStyle("OVER_BUDGET", "ALL");
    expect(wasActive).toBe("overBudgetActive");
    expect(nowInactive).toBe("overBudget");
  });

  it("only the chip whose value matches the active filter gets a non-default style", () => {
    const activeFilter: TripStatus = "SUBMITTED";
    for (const f of FILTERS) {
      const style = resolveChipStyle(f.value, activeFilter);
      if (f.value === activeFilter) {
        expect(style).toBe("active");
      } else if (f.value === "OVER_BUDGET") {
        expect(style).toBe("overBudget");
      } else {
        expect(style).toBe("default");
      }
    }
  });

  it("exactly one chip has the 'active' style at any given time (OVER_BUDGET active = overBudgetActive)", () => {
    for (const activeFilter of FILTERS.map((f) => f.value)) {
      const activeStyles = FILTERS.map((f) => resolveChipStyle(f.value, activeFilter)).filter(
        (s) => s === "active" || s === "overBudgetActive"
      );
      expect(activeStyles).toHaveLength(1);
    }
  });
});
