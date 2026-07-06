/**
 * Tests for the mobile onboarding gate that forces a new/incomplete user to
 * finish their profile before reaching the tabs (mirrors the web
 * OnboardingGuard).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Previously a signed-in employee landed directly in the tabs and a PENDING
 * user could wander the app without ever completing (and thus activating) their
 * profile. The gate in `app/(home)/_layout.tsx` closes that hole by rendering
 * `<OnboardingGate>` whenever `needsOnboarding(currentUser)` is true for a
 * non-external user.
 *
 * Covered
 *   ✓ needsOnboarding logic (name / department / President exceptions)
 *   ✓ incomplete employee profile          → gate renders, no tabs
 *   ✓ complete employee profile            → gate does NOT render
 *   ✓ President with a name (no dept)       → gate does NOT render
 *   ✓ external user with incomplete profile → gate does NOT render (external
 *     users are redirected to their own flow)
 */

import { needsOnboarding } from "../components/OnboardingGate";

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

let mockSegments: string[] = [];
let mockCurrentUser:
  | {
      isExternal?: boolean;
      fullName?: string | null;
      department?: string | null;
      role?: string | null;
      status?: string | null;
    }
  | undefined = undefined;
let mockRedirectHref: string | null = null;
let mockGateRendered = false;
let mockPendingGateRendered = false;

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({
    isSignedIn: true,
    isLoaded: true,
    getToken: jest.fn().mockResolvedValue("token"),
  }),
}));

jest.mock("@workspace/api-client-react", () => ({
  setAuthTokenGetter: jest.fn(),
  useGetCurrentUser: () => ({ data: mockCurrentUser, isLoading: false }),
}));

jest.mock("expo-router", () => {
  const React = require("react");
  const Redirect = ({ href }: { href: string }) => {
    mockRedirectHref = href;
    return null;
  };
  const Stack: React.FC<{ children?: React.ReactNode }> & { Screen: React.FC } = ({
    children,
  }) => React.createElement(React.Fragment, null, children);
  Stack.Screen = () => null;
  return { Redirect, Stack, useSegments: () => mockSegments };
});

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#fff",
    foreground: "#000",
    primary: "#0ea5e9",
  }),
}));

// The gate itself is exercised through the layout; a light stand-in lets us
// assert whether the layout chose to render it without pulling in the full
// picker / mutation stack.
jest.mock("@/components/OnboardingGate", () => {
  const React = require("react");
  const actual = jest.requireActual("../components/OnboardingGate");
  return {
    __esModule: true,
    needsOnboarding: actual.needsOnboarding,
    default: () => {
      mockGateRendered = true;
      return React.createElement(React.Fragment, null);
    },
  };
});

// A light stand-in for the pending-approval screen so the layout tests can
// assert the branch was chosen without pulling in Clerk / safe-area / i18n.
jest.mock("@/components/PendingApprovalGate", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: () => {
      mockPendingGateRendered = true;
      return React.createElement(React.Fragment, null);
    },
  };
});

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import HomeLayout from "../app/(home)/_layout";

let currentTree: ReturnType<typeof create> | null = null;

async function renderLayout() {
  await act(async () => {
    currentTree = create(<HomeLayout />);
    await Promise.resolve();
    await Promise.resolve();
  });
}

// ── needsOnboarding unit tests ────────────────────────────────────────────────

describe("needsOnboarding", () => {
  it("requires a name for any user", () => {
    expect(needsOnboarding({ fullName: "", department: "Finance" })).toBe(true);
    expect(needsOnboarding({ fullName: null, department: "Finance" })).toBe(true);
  });

  it("treats the auto-provisioned placeholder name as missing", () => {
    expect(needsOnboarding({ fullName: "ຜູ້ໃຊ້ໃໝ່", department: "Finance" })).toBe(true);
  });

  it("requires a department for non-Presidents", () => {
    expect(needsOnboarding({ fullName: "Somchai", department: null })).toBe(true);
    expect(needsOnboarding({ fullName: "Somchai", department: "" })).toBe(true);
  });

  it("does not require a department for the President", () => {
    expect(needsOnboarding({ fullName: "Somchai", department: null, role: "PRESIDENT" })).toBe(false);
  });

  it("still requires a name for the President", () => {
    expect(needsOnboarding({ fullName: "", department: null, role: "PRESIDENT" })).toBe(true);
  });

  it("is satisfied by a complete employee profile", () => {
    expect(needsOnboarding({ fullName: "Somchai", department: "Finance", role: "EMPLOYEE" })).toBe(false);
  });
});

// ── layout interception tests ─────────────────────────────────────────────────

describe("HomeLayout — onboarding gate", () => {
  beforeEach(() => {
    mockSegments = ["(home)", "(tabs)"];
    mockCurrentUser = undefined;
    mockRedirectHref = null;
    mockGateRendered = false;
    mockPendingGateRendered = false;
  });

  afterEach(() => {
    if (currentTree) {
      act(() => currentTree!.unmount());
      currentTree = null;
    }
  });

  it("renders the gate for an employee with an incomplete profile", async () => {
    mockCurrentUser = { isExternal: false, fullName: "", department: null, role: "EMPLOYEE" };

    await renderLayout();

    expect(mockGateRendered).toBe(true);
    expect(mockRedirectHref).toBeNull();
  });

  it("does NOT render the gate for a complete, active employee profile", async () => {
    mockCurrentUser = {
      isExternal: false,
      fullName: "Somchai Phongsavanh",
      department: "Finance",
      role: "EMPLOYEE",
      status: "ACTIVE",
    };

    await renderLayout();

    expect(mockGateRendered).toBe(false);
    expect(mockPendingGateRendered).toBe(false);
  });

  it("renders the pending screen for a complete profile that is still PENDING", async () => {
    mockCurrentUser = {
      isExternal: false,
      fullName: "Somchai Phongsavanh",
      department: "Finance",
      role: "EMPLOYEE",
      status: "PENDING",
    };

    await renderLayout();

    expect(mockGateRendered).toBe(false);
    expect(mockPendingGateRendered).toBe(true);
    expect(mockRedirectHref).toBeNull();
  });

  it("shows onboarding (not the pending screen) when a PENDING user's profile is incomplete", async () => {
    mockCurrentUser = {
      isExternal: false,
      fullName: "",
      department: null,
      role: "EMPLOYEE",
      status: "PENDING",
    };

    await renderLayout();

    expect(mockGateRendered).toBe(true);
    expect(mockPendingGateRendered).toBe(false);
  });

  it("does NOT render the pending screen for an external PENDING user", async () => {
    mockSegments = ["(home)", "external"];
    mockCurrentUser = {
      isExternal: true,
      fullName: "Ext User",
      department: null,
      status: "PENDING",
    };

    await renderLayout();

    expect(mockPendingGateRendered).toBe(false);
  });

  it("does NOT render the gate for a President who has a name but no department", async () => {
    mockCurrentUser = {
      isExternal: false,
      fullName: "Madam President",
      department: null,
      role: "PRESIDENT",
    };

    await renderLayout();

    expect(mockGateRendered).toBe(false);
  });

  it("does NOT render the gate for an external user (they use their own flow)", async () => {
    mockSegments = ["(home)", "external"];
    mockCurrentUser = { isExternal: true, fullName: "", department: null };

    await renderLayout();

    expect(mockGateRendered).toBe(false);
  });
});
