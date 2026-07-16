/**
 * Session-expiry funnel tests.
 *
 * Verifies the app-level QueryCache/MutationCache onError wiring in App.tsx:
 * any query or mutation failing with a 401 (ApiError from customFetch) must
 * trigger the single registered session-expired handler exactly once — no
 * matter how many concurrent 401s fire — and non-401 failures must never
 * trigger it. `resetSessionExpiryNotice()` re-arms the notice after a fresh
 * sign-in.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@clerk/react", () => ({
  ClerkProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoaded: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ClerkLoading: () => null,
  Show: () => null,
  SignIn: () => null,
  SignUp: () => null,
  useClerk: () => ({ addListener: () => () => {}, signOut: vi.fn() }),
  useAuth: () => ({ getToken: async () => null, isSignedIn: false }),
}));

import {
  queryClient,
  setSessionExpiredHandler,
  resetSessionExpiryNotice,
} from "../App";

function apiError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

describe("global session-expiry funnel", () => {
  const handler = vi.fn();

  beforeEach(() => {
    handler.mockClear();
    queryClient.clear();
    resetSessionExpiryNotice();
    setSessionExpiredHandler(handler);
  });

  it("fires the handler once for a 401 query error", async () => {
    await expect(
      queryClient.fetchQuery({
        queryKey: ["t-401"],
        queryFn: () => Promise.reject(apiError(401)),
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("fires only once for a burst of concurrent 401s", async () => {
    const results = await Promise.allSettled([
      queryClient.fetchQuery({
        queryKey: ["burst-a"],
        queryFn: () => Promise.reject(apiError(401)),
      }),
      queryClient.fetchQuery({
        queryKey: ["burst-b"],
        queryFn: () => Promise.reject(apiError(401)),
      }),
      queryClient.fetchQuery({
        queryKey: ["burst-c"],
        queryFn: () => Promise.reject(apiError(401)),
      }),
    ]);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("re-arms after resetSessionExpiryNotice (fresh sign-in)", async () => {
    await queryClient
      .fetchQuery({
        queryKey: ["rearm-1"],
        queryFn: () => Promise.reject(apiError(401)),
      })
      .catch(() => {});
    expect(handler).toHaveBeenCalledTimes(1);

    resetSessionExpiryNotice();

    await queryClient
      .fetchQuery({
        queryKey: ["rearm-2"],
        queryFn: () => Promise.reject(apiError(401)),
      })
      .catch(() => {});
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("ignores 403 and 500 errors (not session expiry)", async () => {
    await queryClient
      .fetchQuery({
        queryKey: ["t-403"],
        queryFn: () => Promise.reject(apiError(403)),
      })
      .catch(() => {});
    await queryClient
      .fetchQuery({
        queryKey: ["t-500"],
        queryFn: () => Promise.reject(apiError(500)),
        retry: false,
      })
      .catch(() => {});

    expect(handler).not.toHaveBeenCalled();
  });

  it("fires for a 401 mutation error too", async () => {
    const mutation = queryClient
      .getMutationCache()
      .build(queryClient, { mutationFn: () => Promise.reject(apiError(401)) });

    await mutation.execute(undefined).catch(() => {});

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
