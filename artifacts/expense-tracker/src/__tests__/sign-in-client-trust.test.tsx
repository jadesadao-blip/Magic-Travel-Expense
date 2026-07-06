/**
 * New-device email-verification (Clerk "needs_client_trust") coverage for the
 * WEB app.
 *
 * Background: on mobile the sign-in form is hand-rolled, so it owns the
 * `needs_client_trust` branch (send email code → enter code → finalize) and has
 * dedicated unit tests for it. The web app is deliberately different: it mounts
 * Clerk's drop-in <SignIn> component, and that component owns the entire
 * password sign-in + new-device email-code flow internally (the web app is on
 * @clerk/react Core 3 / clerk-js v6, which implements `needs_client_trust`
 * instead of crashing). There is no web-owned password/email-code code to drive.
 *
 * Therefore the regression that would silently lock legitimate users out on a
 * new device in the browser is: the sign-in surface stops mounting Clerk's
 * <SignIn> drop-in (e.g. someone replaces it with a hand-rolled form like mobile
 * and forgets the needs_client_trust branch, or removes it entirely). These
 * tests render the REAL <App/> routing graph while signed-out and assert:
 *   1. A signed-out visitor at "/" is redirected to the "/sign-in" surface.
 *   2. That surface actually mounts Clerk's <SignIn> drop-in — the component
 *      that handles the new-device email verification flow.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

/* ── Clerk: behave as a signed-OUT, fully-loaded session. The <SignIn> drop-in
 *    is rendered as an identifiable marker so we can assert it mounts. ─────── */

vi.mock("@clerk/react", () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoaded: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoading: () => null,
  Show: ({ when, children }: { when: string; children: React.ReactNode }) =>
    when === "signed-out" ? <>{children}</> : null,
  // The real component from Clerk owns the needs_client_trust / email-code flow;
  // here it stands in as a detectable marker so we can prove it is mounted.
  SignIn: (props: { path?: string }) => (
    <div data-testid="clerk-signin" data-path={props.path}>
      clerk sign-in drop-in
    </div>
  ),
  SignUp: () => null,
  useClerk: () => ({
    addListener: () => () => {},
    signOut: vi.fn(),
  }),
  useAuth: () => ({ getToken: async () => null }),
}));

/* ── api-client-react: keep real exports, current-user hook is never reached
 *    while signed-out but must not explode if imported. ───────────────────── */

vi.mock("@workspace/api-client-react", async (importActual) => {
  const actual =
    await importActual<typeof import("@workspace/api-client-react")>();
  return {
    ...actual,
    useGetCurrentUser: () => ({
      data: undefined,
      isLoading: false,
      isFetching: false,
      refetch: vi.fn(),
    }),
    setAuthTokenGetter: vi.fn(),
  };
});

/* ── Dev-only helpers stubbed out so the sign-in surface stays lightweight ── */

vi.mock("@dev/TestUserPanel", () => ({ default: () => null }));
vi.mock("@dev/TestStatusWidget", () => ({ default: () => null }));

/* ── Import App AFTER mocks ──────────────────────────────────────────────── */

import App from "@/App";

function goTo(path: string) {
  window.history.pushState({}, "", path);
}

describe("web new-device email verification (Clerk needs_client_trust)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects a signed-out visitor from '/' to the sign-in surface", async () => {
    goTo("/");

    render(<App />);

    // HomeRedirect sends signed-out users to /sign-in, where the Clerk drop-in
    // (which owns the new-device email-code flow) is mounted.
    expect(await screen.findByTestId("clerk-signin")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/sign-in");
  });

  it("mounts Clerk's <SignIn> drop-in on '/sign-in' so the new-device email-code flow is available", async () => {
    goTo("/sign-in");

    render(<App />);

    const signIn = await screen.findByTestId("clerk-signin");
    expect(signIn).toBeInTheDocument();
    // Path-based routing must stay pinned to the sign-in route, otherwise
    // Clerk's multi-step verification (email code entry) cannot navigate.
    expect(signIn).toHaveAttribute("data-path", "/sign-in");
  });
});
