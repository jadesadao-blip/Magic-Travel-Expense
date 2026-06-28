/**
 * Routing-isolation tests for the external-user experience.
 *
 * These render the REAL <App/> (App.tsx) so the actual routing graph —
 * ClerkProviderWithRoutes → ProtectedRoutes → OnboardingGuard →
 * ExternalAwareApp → (ExternalRoutes | EmployeeRoutes) — is exercised. Only
 * the leaves are stubbed:
 *   - @clerk/react is mocked so the app behaves as "signed-in, Clerk loaded"
 *     without a real Clerk instance.
 *   - useGetCurrentUser is overridden to return a fixed external/employee user.
 *   - AppLayout, GlobalAddExpense and the two landing pages are stubbed to
 *     lightweight markers so we can assert which shell rendered without pulling
 *     in their data hooks. ExternalLayout is kept REAL (it carries the
 *     `nav-external-trips` testid used to detect the external shell).
 *
 * What is verified:
 *   1. An external user (isExternal: true) is routed into the external shell
 *      (ExternalLayout + /external) and NEVER reaches the employee shell —
 *      even when the URL points at an employee route like /dashboard.
 *   2. An employee user (isExternal: false) lands on the employee shell
 *      unchanged, and never sees the external nav.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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

/* ── Leaf stubs so we can detect each shell without its data hooks ────────── */

vi.mock("@/components/layout/AppLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="employee-shell">{children}</div>
  ),
}));

vi.mock("@/components/GlobalAddExpense", () => ({ default: () => null }));

vi.mock("@/pages/dashboard", () => ({
  default: () => <div data-testid="page-dashboard">dashboard</div>,
}));

vi.mock("@/pages/external/list", () => ({
  default: () => <div data-testid="page-external-list">external trips</div>,
}));

vi.mock("@dev/TestStatusWidget", () => ({ default: () => null }));
vi.mock("@dev/TestUserPanel", () => ({ default: () => null }));

/* ── Import App AFTER mocks ──────────────────────────────────────────────── */

import App from "@/App";

/* ── Helpers ─────────────────────────────────────────────────────────────── */

const EXTERNAL_DEPT = "ບຸກຄົນພາຍນອກ";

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

describe("external vs employee routing isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("routes an external user into the external shell, never the employee shell", async () => {
    setUser({ isExternal: true, department: EXTERNAL_DEPT });
    goTo("/external");

    render(<App />);

    // Real ExternalLayout renders its nav landmark.
    expect(await screen.findByTestId("nav-external-trips")).toBeInTheDocument();
    expect(await screen.findByTestId("page-external-list")).toBeInTheDocument();

    // The employee shell must never appear for an external user.
    expect(screen.queryByTestId("employee-shell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("page-dashboard")).not.toBeInTheDocument();
  });

  it("keeps an external user out of employee routes even when the URL is /dashboard", async () => {
    setUser({ isExternal: true, department: EXTERNAL_DEPT });
    // Point the URL at an employee route — the external shell must take over
    // and redirect to /external instead of rendering the employee dashboard.
    goTo("/dashboard");

    render(<App />);

    expect(await screen.findByTestId("nav-external-trips")).toBeInTheDocument();
    // The external shell must redirect the URL off the employee route to /external.
    await waitFor(() => expect(window.location.pathname).toBe("/external"));
    expect(screen.queryByTestId("employee-shell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("page-dashboard")).not.toBeInTheDocument();
  });

  it("lands an employee user on the employee shell, never the external nav", async () => {
    setUser({ isExternal: false, department: "ການເງິນ" });
    goTo("/dashboard");

    render(<App />);

    expect(await screen.findByTestId("employee-shell")).toBeInTheDocument();
    expect(await screen.findByTestId("page-dashboard")).toBeInTheDocument();

    // No external nav for an employee.
    expect(screen.queryByTestId("nav-external-trips")).not.toBeInTheDocument();
    expect(screen.queryByTestId("page-external-list")).not.toBeInTheDocument();
  });
});
