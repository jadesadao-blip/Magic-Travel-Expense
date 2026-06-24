/**
 * Unit tests for the sign-in button in app/index.tsx.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The `handleSignIn` guard — "only call Linking.openURL when
 * EXPO_PUBLIC_DOMAIN is set" — was previously exercised only by a
 * Playwright e2e test that requires Metro to be running.  These tests
 * replicate the same two paths (domain absent / domain present) at the
 * component level using react-test-renderer, so they run in CI without
 * Metro or any network connection.
 *
 * Covered
 *   ✓ Sign-in button press does NOT call Linking.openURL when domain is unset
 *   ✓ Sign-in button press DOES call Linking.openURL with the correct URL
 *     when domain is set
 */

// ── module mocks (must come before any component import) ─────────────────────

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isSignedIn: false, isLoaded: true }),
  useClerk: () => ({ client: null, setActive: jest.fn() }),
}));

jest.mock("expo-router", () => ({
  Redirect: () => null,
}));

jest.mock("expo-linking", () => ({
  openURL: jest.fn(),
}));

// PNG assets are not handled by Jest's transformer; map them to a plain string.
jest.mock("../assets/icon.png", () => "icon-stub", { virtual: true });

// ── imports (after mocks) ─────────────────────────────────────────────────────

import React from "react";
import { act, create } from "react-test-renderer";
import * as Linking from "expo-linking";
import Index from "../app/index";

// ── helpers ───────────────────────────────────────────────────────────────────

const mockOpenURL = () => Linking.openURL as jest.Mock;

let currentTree: ReturnType<typeof create> | null = null;

function renderIndex() {
  act(() => {
    currentTree = create(<Index />);
  });
  return currentTree!;
}

function tapSignIn(tree: ReturnType<typeof create>) {
  const button = tree.root.findByProps({ testID: "sign-in-button" });
  const onPress = button.props.onPress as () => void;
  // onPress receives a GestureResponderEvent; we don't need to supply it.
  act(() => {
    onPress();
  });
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("Index — sign-in button", () => {
  const ORIGINAL_DOMAIN = process.env.EXPO_PUBLIC_DOMAIN;

  beforeEach(() => {
    mockOpenURL().mockClear();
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
    // Restore whatever was in place before the test ran.
    if (ORIGINAL_DOMAIN === undefined) {
      delete process.env.EXPO_PUBLIC_DOMAIN;
    } else {
      process.env.EXPO_PUBLIC_DOMAIN = ORIGINAL_DOMAIN;
    }
  });

  it("does NOT call Linking.openURL when EXPO_PUBLIC_DOMAIN is unset", () => {
    delete process.env.EXPO_PUBLIC_DOMAIN;

    const tree = renderIndex();

    tapSignIn(tree);

    expect(mockOpenURL()).not.toHaveBeenCalled();
  });

  it("calls Linking.openURL with the expected URL when EXPO_PUBLIC_DOMAIN is set", () => {
    process.env.EXPO_PUBLIC_DOMAIN = "example.replit.app";

    const tree = renderIndex();

    tapSignIn(tree);

    expect(mockOpenURL()).toHaveBeenCalledTimes(1);
    expect(mockOpenURL()).toHaveBeenCalledWith(
      "https://example.replit.app"
    );
  });
});
