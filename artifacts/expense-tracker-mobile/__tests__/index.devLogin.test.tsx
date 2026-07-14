/**
 * Unit tests for the DEV role-login buttons in app/index.tsx.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Each DEV role button (EMPLOYEE, MANAGER, FINANCE, …) calls
 * `handleDevLogin`, which POSTs to `/api/dev/sign-in-ticket` and then
 * runs Clerk's `client.signIn.create({ strategy: "ticket", … })`.  Until
 * now these paths were only ever exercised by Playwright e2e tests that
 * require Metro to be running.  These tests replicate the key paths at the
 * component level using react-test-renderer, so they run in CI without
 * Metro, Clerk, or any network connection.
 *
 * Covered
 *   ✓ Tapping a dev-login button while one is already loading is a no-op
 *     (the `devLoading` guard prevents a second fetch)
 *   ✓ A successful ticket fetch + Clerk sign-in calls `setActive` with the
 *     returned session ID
 *   ✓ A non-ok fetch response surfaces the dev-login error (dev-login-error
 *     testID appears)
 *   ✓ A rejected (network-failed) fetch surfaces the dev-login error via the
 *     catch branch (distinct message from the non-ok branch)
 */

// ── mutable Clerk doubles (read by the hoisted mock below) ──────────────────

const mockSetActive = jest.fn();
const mockSignInCreate = jest.fn();
const mockClient = { signIn: { create: mockSignInCreate } };

// ── module mocks (must come before any component import) ─────────────────────

jest.mock("expo-web-browser", () => ({
  maybeCompleteAuthSession: jest.fn(),
}));

jest.mock("expo-auth-session", () => ({
  makeRedirectUri: jest.fn(() => "exp://redirect"),
}));

jest.mock("@clerk/expo", () => ({
  useSSO: () => ({ startSSOFlow: jest.fn() }),
  useAuth: () => ({ isSignedIn: false, isLoaded: true }),
  useClerk: () => ({ client: mockClient, setActive: mockSetActive }),
  // index.tsx calls useSignIn() at render time for the in-app password
  // flow; dev-login does not exercise it, so a stub is sufficient here.
  useSignIn: () => ({ signIn: null, fetchStatus: "idle" }),
  useSignUp: () => ({ signUp: null }),
}));

jest.mock("expo-router", () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock("expo-linking", () => ({
  openURL: jest.fn(),
}));

// PNG assets are not handled by Jest's transformer; map them to a plain string.
jest.mock("../assets/icon.png", () => "icon-stub", { virtual: true });

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import Index from "../app/index";

// ── helpers ───────────────────────────────────────────────────────────────────

let currentTree: ReturnType<typeof create> | null = null;

function renderIndex() {
  act(() => {
    currentTree = create(<Index />);
  });
  return currentTree!;
}

function devButtonOnPress(
  tree: ReturnType<typeof create>,
  role: string,
): () => void {
  const button = tree.root.findByProps({
    testID: `dev-login-${role.toLowerCase()}`,
  });
  return button.props.onPress as () => void;
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("Index — dev-login buttons", () => {
  const ORIGINAL_DOMAIN = process.env.EXPO_PUBLIC_DOMAIN;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    mockSetActive.mockReset();
    mockSignInCreate.mockReset();
    delete process.env.EXPO_PUBLIC_DOMAIN;
    // handleDevLogin logs via console.warn on the error paths; silence it.
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    // Unmounting runs the component's cleanup effect, which clears the
    // showDevError timeout so it can't fire after the test (and Jest) tears
    // down — avoiding "not wrapped in act" / "import after teardown" noise.
    if (currentTree) {
      act(() => {
        currentTree!.unmount();
      });
      currentTree = null;
    }
    warnSpy.mockRestore();
    // @ts-expect-error allow deleting the test override
    delete global.fetch;
    if (ORIGINAL_DOMAIN === undefined) {
      delete process.env.EXPO_PUBLIC_DOMAIN;
    } else {
      process.env.EXPO_PUBLIC_DOMAIN = ORIGINAL_DOMAIN;
    }
  });

  it("ignores a second tap while a dev-login is already in flight", async () => {
    // First fetch never resolves, so `devLoading` stays set and the guard
    // (`if (!client || devLoading) return`) should block the second tap.
    const fetchMock = jest.fn().mockReturnValue(new Promise(() => {}));
    global.fetch = fetchMock as unknown as typeof fetch;

    const tree = renderIndex();

    await act(async () => {
      devButtonOnPress(tree, "EMPLOYEE")();
    });
    await act(async () => {
      devButtonOnPress(tree, "MANAGER")();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/dev/sign-in-ticket",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("calls setActive with the returned session ID on a successful sign-in", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ticket: "tkt_abc" }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    mockSignInCreate.mockResolvedValue({
      status: "complete",
      createdSessionId: "sess_123",
    });

    const tree = renderIndex();

    await act(async () => {
      await devButtonOnPress(tree, "FINANCE")();
    });

    expect(mockSignInCreate).toHaveBeenCalledWith({
      strategy: "ticket",
      ticket: "tkt_abc",
    });
    expect(mockSetActive).toHaveBeenCalledWith({ session: "sess_123" });
  });

  it("surfaces the dev-login error when the ticket fetch is not ok", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: "no test users" }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const tree = renderIndex();

    await act(async () => {
      await devButtonOnPress(tree, "ADMIN")();
    });

    const errorNode = tree.root.findByProps({ testID: "dev-login-error" });
    expect(errorNode).toBeTruthy();
    expect(errorNode.props.children).toBe(
      "ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ແລ່ນ seed-test-users (Login failed — run seed-test-users)",
    );
    // Clerk sign-in must never run when the ticket fetch failed.
    expect(mockSignInCreate).not.toHaveBeenCalled();
    expect(mockSetActive).not.toHaveBeenCalled();
  });

  it("surfaces the dev-login error when the ticket fetch rejects (network failure)", async () => {
    // A rejected fetch (e.g. API unreachable) is caught by handleDevLogin's
    // try/catch, which shows a distinct "check API connection" message rather
    // than the non-ok "run seed-test-users" one.
    const fetchMock = jest.fn().mockRejectedValue(new Error("network down"));
    global.fetch = fetchMock as unknown as typeof fetch;

    const tree = renderIndex();

    await act(async () => {
      await devButtonOnPress(tree, "MANAGER")();
    });

    const errorNode = tree.root.findByProps({ testID: "dev-login-error" });
    expect(errorNode).toBeTruthy();
    expect(errorNode.props.children).toBe(
      "ເຂົ້າສູ່ລະບົບບໍ່ສຳເລັດ — ກວດສອບການເຊື່ອມຕໍ່ API (Login failed — check API connection)",
    );
    // Neither Clerk sign-in nor session activation should run on failure.
    expect(mockSignInCreate).not.toHaveBeenCalled();
    expect(mockSetActive).not.toHaveBeenCalled();
  });
});
