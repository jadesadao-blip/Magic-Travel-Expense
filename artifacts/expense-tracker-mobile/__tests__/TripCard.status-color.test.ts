/**
 * Unit tests for the shared `statusColor` helper (utils/trip.ts).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * `statusColor` paints the badge border and text on every trip card, the
 * approvals queue rows, and the status timeline on trip detail. A rename of a
 * status enum value, or a theming refactor that drops a status token, would
 * silently turn those badges grey.
 *
 * HISTORY — WHY THIS FILE LOOKS DIFFERENT NOW
 * ────────────────────────────────────────────
 * This suite used to inline its own copy of the switch and assert against
 * hardcoded hexes (`#3b82f6`, `#ca8a04`), on the theory that a divergence
 * would be caught at review time. It wasn't: the helper was duplicated in
 * three screens, SUBMITTED and APPROVED drifted to the same amber, and these
 * tests kept passing throughout because they only ever tested their own copy.
 *
 * They now import the real helper and assert against the real palettes. The
 * tests are fewer and they can actually fail.
 */

import { palettes } from "@/constants/theme";
import { statusColor } from "@/utils/trip";

const SCHEMES = ["light", "dark"] as const;

describe("statusColor — status mapping", () => {
  const CASES = [
    ["DRAFT", "statusDraft"],
    ["ACTIVE", "statusActive"],
    ["SUBMITTED", "statusSubmitted"],
    ["APPROVED", "statusApproved"],
    ["CLEARED", "statusCleared"],
    ["REJECTED", "statusRejected"],
  ] as const;

  it.each(CASES)("maps %s to the %s token in both schemes", (status, token) => {
    for (const scheme of SCHEMES) {
      expect(statusColor(status, palettes[scheme])).toBe(palettes[scheme][token]);
    }
  });

  it("gives every status in the flow a distinct color", () => {
    // SUBMITTED and APPROVED were both amber before the helper was unified,
    // making "waiting on a manager" and "manager approved" indistinguishable
    // in the approvals queue. Collapsing any two again should fail here.
    for (const scheme of SCHEMES) {
      const rendered = CASES.map(([status]) => statusColor(status, palettes[scheme]));
      expect(new Set(rendered).size).toBe(CASES.length);
    }
  });
});

describe("statusColor — unknown input", () => {
  it.each(["", "PENDING_REVIEW", "UNKNOWN_STATUS"])(
    "falls back to mutedForeground for %p",
    (status) => {
      expect(statusColor(status, palettes.dark)).toBe(palettes.dark.mutedForeground);
    },
  );

  it.each(["active", "submitted", "approved", "cleared", "rejected", "draft"])(
    "is case-sensitive and does not match %p",
    (status) => {
      // The API returns uppercase enum values; a lowercase match would mask a
      // contract change rather than surfacing it as a grey badge.
      expect(statusColor(status, palettes.dark)).toBe(palettes.dark.mutedForeground);
    },
  );
});

describe("statusColor — theme awareness", () => {
  it("returns a different color per scheme for every status in the flow", () => {
    for (const status of ["DRAFT", "ACTIVE", "SUBMITTED", "APPROVED", "REJECTED"]) {
      expect(statusColor(status, palettes.light)).not.toBe(
        statusColor(status, palettes.dark),
      );
    }
  });
});
