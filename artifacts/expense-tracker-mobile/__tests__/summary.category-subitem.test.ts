/**
 * Unit tests for the category sub-item breakdown rendering in TripSummaryScreen.
 *
 * The mobile summary screen renders a category's sub-item line only when the
 * category carries a truthy `subItem`, matching the web summary which shows it
 * as muted text under the category name:
 *
 *   {cat.subItem ? <Text style={s.catSubItem}>{cat.subItem}</Text> : null}
 *
 * Because @testing-library/react-native does not yet support the React 19 test
 * renderer used by this project, this suite tests the exact visibility
 * condition as a pure function — the same technique used by the advance-cash
 * and long-press menu tests.  When the component condition changes, update
 * shouldShowSubItem to match.
 */

// ---------------------------------------------------------------------------
// Replica of the TripSummaryScreen sub-item visibility condition
//
// Mirrors the JSX guard in app/(home)/trip/summary.tsx:
//   {cat.subItem ? <Text …>{cat.subItem}</Text> : null}
//
// Update this function if the component condition changes.
// ---------------------------------------------------------------------------

function shouldShowSubItem(subItem: string | null | undefined): boolean {
  return !!subItem;
}

describe("TripSummaryScreen — category sub-item visibility", () => {
  it("shows the sub-item line when the category has a non-empty sub-item", () => {
    expect(shouldShowSubItem("ຄ່າທີ່ພັກ")).toBe(true);
  });

  it("hides the sub-item line when the category sub-item is null", () => {
    expect(shouldShowSubItem(null)).toBe(false);
  });

  it("hides the sub-item line when the category sub-item is undefined", () => {
    expect(shouldShowSubItem(undefined)).toBe(false);
  });

  it("hides the sub-item line when the category sub-item is an empty string", () => {
    expect(shouldShowSubItem("")).toBe(false);
  });
});
