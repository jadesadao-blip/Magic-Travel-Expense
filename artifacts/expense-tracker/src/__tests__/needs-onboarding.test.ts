/**
 * Unit tests for needsOnboarding() — the gate in App.tsx that decides whether a
 * signed-in user is bounced to /onboarding before they can use the app.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The President sits above all departments and is never asked to pick one, so a
 * name alone must satisfy onboarding for them (see the matching PATCH /me
 * auto-activation on the server). Every other role still needs BOTH a real name
 * and a department. Without a test, a future change to this gate could silently
 * force the President back into department selection.
 *
 * Covered
 *   ✓ PRESIDENT with a real name and NO department → does NOT need onboarding
 *   ✓ Non-President (EMPLOYEE) with a real name but NO department → needs onboarding
 *   ✓ PRESIDENT with a missing/placeholder name → still needs onboarding
 *   ✓ Non-President with both name and department → does NOT need onboarding
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect } from "vitest";
import { needsOnboarding } from "../App";

const PLACEHOLDER_NAME = "ຜູ້ໃຊ້ໃໝ່";

describe("needsOnboarding", () => {
  it("returns false for a PRESIDENT with a name and no department", () => {
    expect(
      needsOnboarding({ fullName: "Bounnhong", role: "PRESIDENT" }),
    ).toBe(false);
    expect(
      needsOnboarding({ fullName: "Bounnhong", role: "PRESIDENT", department: null }),
    ).toBe(false);
    expect(
      needsOnboarding({ fullName: "Bounnhong", role: "PRESIDENT", department: "" }),
    ).toBe(false);
  });

  it("returns true for a non-President with a name but no department", () => {
    expect(
      needsOnboarding({ fullName: "Somchai", role: "EMPLOYEE" }),
    ).toBe(true);
    expect(
      needsOnboarding({ fullName: "Somchai", role: "EMPLOYEE", department: null }),
    ).toBe(true);
    expect(
      needsOnboarding({ fullName: "Somchai", role: "EMPLOYEE", department: "" }),
    ).toBe(true);
  });

  it("returns true for a PRESIDENT still missing a real name", () => {
    expect(
      needsOnboarding({ fullName: "", role: "PRESIDENT" }),
    ).toBe(true);
    expect(
      needsOnboarding({ fullName: PLACEHOLDER_NAME, role: "PRESIDENT" }),
    ).toBe(true);
  });

  it("returns false for a non-President with both a name and a department", () => {
    expect(
      needsOnboarding({ fullName: "Somchai", role: "EMPLOYEE", department: "Finance" }),
    ).toBe(false);
  });
});
