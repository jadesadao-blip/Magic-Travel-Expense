/**
 * Tests for the external-vs-employee experience gating in
 * app/(home)/_layout.tsx.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The layout decides which product an authenticated user sees based on
 * `currentUser.isExternal` and the active route segments.  A regression here
 * would silently send external (activities-based) users into the employee
 * per-diem dashboard — or let employees reach the /external routes — breaking
 * the entire external flow.  None of this branching was covered before.
 *
 * Strategy
 * --------
 * `<Redirect>` is mocked to record the href it was asked to navigate to,
 * `useSegments` and `useGetCurrentUser` are made configurable per-test, and
 * the layout is rendered with react-test-renderer.  We then assert which (if
 * any) redirect fired.
 *
 * Covered
 *   ✓ external user OUTSIDE /external  → redirected to /(home)/external
 *   ✓ external user INSIDE  /external  → no redirect (renders the stack)
 *   ✓ employee user INSIDE  /external  → redirected to /(home)/(tabs)
 *   ✓ employee user OUTSIDE /external  → no redirect (renders the stack)
 *   ✓ unauthenticated user             → redirected to the sign-in route
 */

// ── mock variables (names start with "mock" so jest hoisting allows them) ─────

let mockSegments: string[] = [];
let mockCurrentUser:
  | { isExternal?: boolean; fullName?: string | null; department?: string | null; role?: string | null }
  | undefined = undefined;
let mockUserLoading = false;
let mockIsSignedIn = true;
let mockRedirectHref: string | null = null;

// ── module mocks (must precede any component import) ──────────────────────────

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({
    isSignedIn: mockIsSignedIn,
    isLoaded: true,
    getToken: jest.fn().mockResolvedValue("token"),
  }),
}));

jest.mock("@workspace/api-client-react", () => ({
  setAuthTokenGetter: jest.fn(),
  useGetCurrentUser: () => ({
    data: mockCurrentUser,
    isLoading: mockUserLoading,
  }),
}));

jest.mock("expo-router", () => {
  const React = require("react");
  const Redirect = ({ href }: { href: string }) => {
    mockRedirectHref = href;
    return null;
  };
  const Stack: React.FC<{ children?: React.ReactNode }> & {
    Screen: React.FC;
  } = ({ children }) => React.createElement(React.Fragment, null, children);
  Stack.Screen = () => null;
  return {
    Redirect,
    Stack,
    useSegments: () => mockSegments,
  };
});

jest.mock("@/hooks/useColors", () => ({
  useColors: () => ({
    background: "#ffffff",
    foreground: "#000000",
    primary: "#0ea5e9",
  }),
}));

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import HomeLayout from "../app/(home)/_layout";

// ── helpers ───────────────────────────────────────────────────────────────────

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
}

let currentTree: ReturnType<typeof create> | null = null;

async function renderLayout() {
  await act(async () => {
    currentTree = create(<HomeLayout />);
    await flushPromises();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("HomeLayout — external vs employee gating", () => {
  beforeEach(() => {
    mockSegments = [];
    mockCurrentUser = undefined;
    mockUserLoading = false;
    mockIsSignedIn = true;
    mockRedirectHref = null;
  });

  afterEach(() => {
    if (currentTree) {
      act(() => currentTree!.unmount());
      currentTree = null;
    }
  });

  it("redirects an external user away from the employee tabs", async () => {
    mockCurrentUser = { isExternal: true };
    mockSegments = ["(home)", "(tabs)"];

    await renderLayout();

    expect(mockRedirectHref).toBe("/(home)/external");
  });

  it("does NOT redirect an external user already inside /external", async () => {
    mockCurrentUser = { isExternal: true };
    mockSegments = ["(home)", "external"];

    await renderLayout();

    expect(mockRedirectHref).toBeNull();
  });

  it("redirects an employee (non-external) user out of /external", async () => {
    mockCurrentUser = { isExternal: false };
    mockSegments = ["(home)", "external", "[id]"];

    await renderLayout();

    expect(mockRedirectHref).toBe("/(home)/(tabs)");
  });

  it("does NOT redirect an employee user inside the employee tabs", async () => {
    // A complete profile so the onboarding gate does not intercept.
    mockCurrentUser = {
      isExternal: false,
      fullName: "Somchai Phongsavanh",
      department: "Finance",
      role: "EMPLOYEE",
    };
    mockSegments = ["(home)", "(tabs)"];

    await renderLayout();

    expect(mockRedirectHref).toBeNull();
  });

  it("redirects an unauthenticated user to the sign-in route", async () => {
    mockIsSignedIn = false;

    await renderLayout();

    // Sign-in lives at the root route (app/index.tsx); there is no
    // separate /(auth)/sign-in route in this app.
    expect(mockRedirectHref).toBe("/");
  });
});
