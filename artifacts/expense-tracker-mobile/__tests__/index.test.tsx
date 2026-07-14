/**
 * Unit tests for the in-app sign-in form in app/index.tsx.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The landing screen used to redirect to the web app via
 * `Linking.openURL`. It now signs in directly with Clerk's
 * `signIn.password(...)` flow (email + password entered in the app).
 * These tests exercise that flow at the component level using
 * react-test-renderer, so they run in CI without Metro or a network.
 *
 * Covered
 *   ✓ The sign-in button does NOT call signIn.password while the email /
 *     password fields are empty (the guard short-circuits).
 *   ✓ Entering an email + password and pressing sign-in calls
 *     signIn.password with the trimmed credentials.
 *   ✓ NEW-DEVICE VERIFICATION: when signIn.password reports
 *     `needs_client_trust`, the app sends an email code, shows the
 *     code-entry UI, and verifying the code calls finalize + navigates in.
 *     This branch has no other coverage, so a regression would silently
 *     lock legitimate users out on new devices.
 */

// ── module mocks (must come before any component import) ─────────────────────

const mockPassword = jest.fn().mockResolvedValue({ error: null });
const mockFinalize = jest.fn(
  async (opts?: { navigate?: (arg: { session?: unknown }) => void }) => {
    // Mirror the real finalize: invoke the caller's navigate callback so the
    // test can assert the explicit fallback navigation fires.
    opts?.navigate?.({ session: {} });
  },
);
const mockSendEmailCode = jest.fn().mockResolvedValue(undefined);
const mockVerifyEmailCode = jest.fn().mockResolvedValue(undefined);
const mockReset = jest.fn();
const mockReplace = jest.fn();

const mockSignIn = {
  password: mockPassword,
  finalize: mockFinalize,
  status: "complete",
  supportedSecondFactors: [] as { strategy: string }[],
  mfa: {
    sendEmailCode: mockSendEmailCode,
    verifyEmailCode: mockVerifyEmailCode,
  },
  reset: mockReset,
};

jest.mock("expo-web-browser", () => ({
  maybeCompleteAuthSession: jest.fn(),
}));

jest.mock("expo-auth-session", () => ({
  makeRedirectUri: jest.fn(() => "exp://redirect"),
}));

jest.mock("@clerk/expo", () => ({
  useSSO: () => ({ startSSOFlow: jest.fn() }),
  useAuth: () => ({ isSignedIn: false, isLoaded: true }),
  useClerk: () => ({ client: null, setActive: jest.fn() }),
  useSignIn: () => ({ signIn: mockSignIn, fetchStatus: "idle" }),
  useSignUp: () => ({ signUp: null }),
}));

jest.mock("expo-router", () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
}));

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

// A testID on a RN <TextInput>/<Text> can match both the composite element and
// its host fiber, so a props query may return more than one node. Count only
// host nodes (string `type`) to get a stable, DOM-like element count.
function countByTestID(tree: ReturnType<typeof create>, testID: string) {
  return tree.root
    .findAllByProps({ testID })
    .filter((node) => typeof node.type === "string").length;
}

function setInput(tree: ReturnType<typeof create>, testID: string, value: string) {
  const input = tree.root
    .findAllByProps({ testID })
    .find((node) => typeof node.props.onChangeText === "function");
  if (!input) throw new Error(`no input with onChangeText for testID "${testID}"`);
  const onChangeText = input.props.onChangeText as (text: string) => void;
  act(() => {
    onChangeText(value);
  });
}

async function tapById(tree: ReturnType<typeof create>, testID: string) {
  const el = tree.root
    .findAllByProps({ testID })
    .find((node) => typeof node.props.onPress === "function");
  if (!el) throw new Error(`no pressable with onPress for testID "${testID}"`);
  const onPress = el.props.onPress as () => void;
  await act(async () => {
    onPress();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("Index — sign-in form", () => {
  beforeEach(() => {
    mockPassword.mockClear();
    mockFinalize.mockClear();
    mockSendEmailCode.mockClear();
    mockVerifyEmailCode.mockClear();
    mockReset.mockClear();
    mockReplace.mockClear();
    // Reset the shared signIn stub to its default "already trusted" state so
    // each test starts from a clean, complete-on-password baseline.
    mockPassword.mockResolvedValue({ error: null });
    mockSignIn.status = "complete";
    mockSignIn.supportedSecondFactors = [];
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
  });

  it("does NOT call signIn.password while email/password are empty", async () => {
    const tree = renderIndex();

    await tapById(tree, "sign-in-button");

    expect(mockPassword).not.toHaveBeenCalled();
  });

  it("calls signIn.password with the entered credentials", async () => {
    const tree = renderIndex();

    setInput(tree, "email-input", "  user@example.com  ");
    setInput(tree, "password-input", "s3cret");

    await tapById(tree, "sign-in-button");

    expect(mockPassword).toHaveBeenCalledTimes(1);
    expect(mockPassword).toHaveBeenCalledWith({
      emailAddress: "user@example.com",
      password: "s3cret",
    });
  });

  it("new-device sign-in: sends an email code, shows the verify UI, and finalizes on a valid code", async () => {
    // signIn.password succeeds but Clerk requires the device to be verified.
    mockSignIn.status = "needs_client_trust";
    mockSignIn.supportedSecondFactors = [{ strategy: "email_code" }];

    const tree = renderIndex();

    // The verify UI is not shown before sign-in is attempted.
    expect(countByTestID(tree, "verify-code-input")).toBe(0);

    setInput(tree, "email-input", "user@example.com");
    setInput(tree, "password-input", "s3cret");
    await tapById(tree, "sign-in-button");

    // An email code was sent and the code-entry UI is now visible.
    expect(mockSendEmailCode).toHaveBeenCalledTimes(1);
    expect(countByTestID(tree, "verify-code-input")).toBe(1);
    // We are no longer on the password step.
    expect(countByTestID(tree, "password-input")).toBe(0);
    // finalize must NOT have been called yet — the device isn't trusted.
    expect(mockFinalize).not.toHaveBeenCalled();

    // Verifying the code completes the sign-in.
    mockSignIn.status = "complete";
    setInput(tree, "verify-code-input", "  123456  ");
    await tapById(tree, "verify-code-button");

    expect(mockVerifyEmailCode).toHaveBeenCalledTimes(1);
    expect(mockVerifyEmailCode).toHaveBeenCalledWith({ code: "123456" });
    expect(mockFinalize).toHaveBeenCalledTimes(1);
    // finalize's navigate fallback routed into the app.
    expect(mockReplace).toHaveBeenCalledWith("/(home)/(tabs)");
  });

  it("new-device sign-in: does NOT verify while the code field is empty", async () => {
    mockSignIn.status = "needs_client_trust";
    mockSignIn.supportedSecondFactors = [{ strategy: "email_code" }];

    const tree = renderIndex();

    setInput(tree, "email-input", "user@example.com");
    setInput(tree, "password-input", "s3cret");
    await tapById(tree, "sign-in-button");

    // The verify UI is present, but tapping verify with an empty code is a no-op.
    await tapById(tree, "verify-code-button");

    expect(mockVerifyEmailCode).not.toHaveBeenCalled();
    expect(mockFinalize).not.toHaveBeenCalled();
  });

  it("new-device sign-in: surfaces an error when the code cannot be verified", async () => {
    mockSignIn.status = "needs_client_trust";
    mockSignIn.supportedSecondFactors = [{ strategy: "email_code" }];

    const tree = renderIndex();

    setInput(tree, "email-input", "user@example.com");
    setInput(tree, "password-input", "s3cret");
    await tapById(tree, "sign-in-button");

    // Verification stays incomplete (e.g. wrong code) — status never flips to
    // "complete", so finalize must not run and an error is shown.
    mockSignIn.status = "needs_client_trust";
    setInput(tree, "verify-code-input", "000000");
    await tapById(tree, "verify-code-button");

    expect(mockVerifyEmailCode).toHaveBeenCalledTimes(1);
    expect(mockFinalize).not.toHaveBeenCalled();
    expect(countByTestID(tree, "sign-in-error")).toBe(1);
  });
});
