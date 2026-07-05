/**
 * Precedence tests for the name-entry gate (ProfileSetupGate).
 *
 * These render the REAL <App/> so the actual routing graph —
 * ClerkProviderWithRoutes → ProtectedRoutes → OnboardingGuard — is exercised.
 * Only the leaves are stubbed:
 *   - @clerk/react is mocked so the app behaves as "signed-in, Clerk loaded".
 *   - useGetCurrentUser is overridden to return a fixed current user.
 *   - ProfileSetupGate, the Onboarding page and AppLayout are stubbed to
 *     lightweight markers so we can assert which surface OnboardingGuard chose
 *     without pulling in their data hooks.
 *
 * What is verified:
 *   1. When user.needsProfileUpdate is true the name-entry gate is shown, and it
 *      takes precedence over the onboarding redirect even when the user would
 *      otherwise be sent to /onboarding (missing department).
 *   2. Once needsProfileUpdate is false the gate is gone and a fully-onboarded
 *      user lands on the app shell instead.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Clerk: behave as a signed-in, fully-loaded session ──────────────────── */

vi.mock("@clerk/react", () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoaded: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoading: () => null,
  Show: ({ when, children }: { when: string; children: React.ReactNode }) =>
    when === "signed-in" ? <>{children}</> : null,
  SignIn: () => null,
  SignUp: () => null,
  useClerk: () => ({
    addListener: () => () => {},
    signOut: vi.fn(),
  }),
  useAuth: () => ({ getToken: async () => null }),
}));

/* ── api-client-react: keep real exports, override the current-user hook ──── */

const mockUseGetCurrentUser = vi.fn();

vi.mock("@workspace/api-client-react", async (importActual) => {
  const actual =
    await importActual<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetCurrentUser: (...args: unknown[]) => mockUseGetCurrentUser(...args),
    setAuthTokenGetter: vi.fn(),
  };
});

/* ── Leaf stubs so we can detect each surface without its data hooks ──────── */

vi.mock("@/components/ProfileSetupGate", () => ({
  default: () => <div data-testid="profile-setup-gate">enter your name</div>,
}));

vi.mock("@/pages/onboarding", () => ({
  default: () => <div data-testid="page-onboarding">onboarding</div>,
}));

vi.mock("@/components/layout/AppLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="employee-shell">{children}</div>
  ),
}));

vi.mock("@/components/GlobalAddExpense", () => ({ default: () => null }));

vi.mock("@/pages/dashboard", () => ({
  default: () => <div data-testid="page-dashboard">dashboard</div>,
}));

vi.mock("@dev/TestStatusWidget", () => ({ default: () => null }));
vi.mock("@dev/TestUserPanel", () => ({ default: () => null }));

/* ── Import App AFTER mocks ──────────────────────────────────────────────── */

import App from "@/App";

/* ── Helpers ─────────────────────────────────────────────────────────────── */

function setUser(overrides: Record<string, unknown>) {
  mockUseGetCurrentUser.mockReturnValue({
    data: {
      id: 1,
      fullName: "Test Person",
      department: "ການເງິນ",
      status: "ACTIVE",
      needsProfileUpdate: false,
      isExternal: false,
      role: "EMPLOYEE",
      ...overrides,
    },
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
  });
}

function goTo(path: string) {
  window.history.pushState({}, "", path);
}

/* ── Tests ───────────────────────────────────────────────────────────────── */

describe("ProfileSetupGate name-entry precedence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the name-entry gate when needsProfileUpdate is true, taking precedence over the onboarding redirect", async () => {
    // needsProfileUpdate=true AND a missing department — the latter alone would
    // trigger the /onboarding redirect. The gate must win.
    setUser({ needsProfileUpdate: true, department: null, fullName: "ຜູ້ໃຊ້ໃໝ່" });
    goTo("/dashboard");

    render(<App />);

    expect(await screen.findByTestId("profile-setup-gate")).toBeInTheDocument();

    // The onboarding redirect and the app shell must NOT take over.
    expect(screen.queryByTestId("page-onboarding")).not.toBeInTheDocument();
    expect(screen.queryByTestId("employee-shell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("page-dashboard")).not.toBeInTheDocument();
    // The gate must not have redirected the URL to /onboarding.
    expect(window.location.pathname).toBe("/dashboard");
  });

  it("does not show the gate once needsProfileUpdate is false and the user is onboarded", async () => {
    setUser({ needsProfileUpdate: false, department: "ການເງິນ", status: "ACTIVE" });
    goTo("/dashboard");

    render(<App />);

    expect(await screen.findByTestId("employee-shell")).toBeInTheDocument();
    expect(await screen.findByTestId("page-dashboard")).toBeInTheDocument();

    // The name-entry gate must be gone.
    expect(screen.queryByTestId("profile-setup-gate")).not.toBeInTheDocument();
  });
});
