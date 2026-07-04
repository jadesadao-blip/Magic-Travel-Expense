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
 */

// ── module mocks (must come before any component import) ─────────────────────

const mockPassword = jest.fn().mockResolvedValue({ error: null });
const mockFinalize = jest.fn().mockResolvedValue(undefined);
const mockSignIn = {
  password: mockPassword,
  finalize: mockFinalize,
  status: "complete",
  supportedSecondFactors: [],
  mfa: {
    sendEmailCode: jest.fn().mockResolvedValue(undefined),
    verifyEmailCode: jest.fn().mockResolvedValue(undefined),
  },
  reset: jest.fn(),
};

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isSignedIn: false, isLoaded: true }),
  useClerk: () => ({ client: null, setActive: jest.fn() }),
  useSignIn: () => ({ signIn: mockSignIn, fetchStatus: "idle" }),
}));

jest.mock("expo-router", () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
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

function setInput(tree: ReturnType<typeof create>, testID: string, value: string) {
  const input = tree.root.findByProps({ testID });
  const onChangeText = input.props.onChangeText as (text: string) => void;
  act(() => {
    onChangeText(value);
  });
}

async function tapSignIn(tree: ReturnType<typeof create>) {
  const button = tree.root.findByProps({ testID: "sign-in-button" });
  const onPress = button.props.onPress as () => void;
  await act(async () => {
    onPress();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("Index — sign-in form", () => {
  beforeEach(() => {
    mockPassword.mockClear();
    mockFinalize.mockClear();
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

    await tapSignIn(tree);

    expect(mockPassword).not.toHaveBeenCalled();
  });

  it("calls signIn.password with the entered credentials", async () => {
    const tree = renderIndex();

    setInput(tree, "email-input", "  user@example.com  ");
    setInput(tree, "password-input", "s3cret");

    await tapSignIn(tree);

    expect(mockPassword).toHaveBeenCalledTimes(1);
    expect(mockPassword).toHaveBeenCalledWith({
      emailAddress: "user@example.com",
      password: "s3cret",
    });
  });
});
