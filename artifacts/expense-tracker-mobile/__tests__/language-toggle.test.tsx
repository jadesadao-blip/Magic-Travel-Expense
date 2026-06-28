/**
 * Unit tests for the runtime Lao/English language switch
 * (i18n/LanguageProvider.tsx + constants/strings).
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * The mobile app exposes a runtime language toggle (Settings, testID
 * "language-toggle") backed by LanguageProvider.  The provider defaults to
 * Lao, switches every screen's copy through the `useI18n()` hook, and
 * persists the choice to AsyncStorage under "mte_language" so it survives an
 * app restart.  None of this was covered by an automated test — a future
 * change could silently leave a screen stuck in Lao or drop the saved
 * preference and nobody would notice until a user complained.
 *
 * Strategy
 * --------
 * We render a small harness component *inside* the real LanguageProvider that
 * pulls representative copy from several screen modules through `useI18n().t`
 * and exposes the real `toggle` via the same "language-toggle" testID the
 * settings screen uses.  We assert every sampled string flips from its Lao to
 * its English value (and back), then verify persistence: the choice is written
 * to AsyncStorage and re-loaded on the next launch, defaulting to Lao when
 * nothing is stored.
 *
 * Covered
 *   ✓ Toggling switches representative copy across multiple screens to English
 *     and back to Lao.
 *   ✓ Toggling to English persists "en" to AsyncStorage under "mte_language".
 *   ✓ A stored "en" preference is re-loaded on the next launch.
 *   ✓ The default stays Lao when nothing is stored.
 */

// ── imports ───────────────────────────────────────────────────────────────────

import React from "react";
import { Text, Pressable } from "react-native";
import { act, create, ReactTestRenderer } from "react-test-renderer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LanguageProvider, useI18n } from "../i18n";
import { strings } from "../constants/strings";

// ── constants ─────────────────────────────────────────────────────────────────

const STORAGE_KEY = "mte_language";

/**
 * Representative copy sampled from several screen modules.  Each entry maps a
 * stable testID to the locale path used to read the value from `t`, so the
 * assertions stay correct even if the wording changes.
 */
const SAMPLES = [
  { testID: "sample-settings", read: (t: typeof strings.lo) => t.settings.profileTitle },
  { testID: "sample-nav", read: (t: typeof strings.lo) => t.nav.tabPending },
  { testID: "sample-home", read: (t: typeof strings.lo) => t.home.filters.all },
  { testID: "sample-summary", read: (t: typeof strings.lo) => t.summary.overviewTitle },
] as const;

// ── harness ───────────────────────────────────────────────────────────────────

function Harness() {
  const { t, lang, toggle } = useI18n();
  return (
    <>
      <Text testID="active-lang">{lang}</Text>
      {SAMPLES.map((s) => (
        <Text key={s.testID} testID={s.testID}>
          {s.read(t)}
        </Text>
      ))}
      <Pressable testID="language-toggle" onPress={toggle} />
    </>
  );
}

// ── helpers ───────────────────────────────────────────────────────────────────

/** Flush pending microtasks (e.g. the provider's async getItem effect). */
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderHarness() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <LanguageProvider>
        <Harness />
      </LanguageProvider>,
    );
  });
  // Let the provider's stored-preference effect resolve.
  await flush();
  return tree;
}

function collectText(node: unknown): string {
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  const inst = node as { children?: unknown[] } | null;
  if (inst && Array.isArray(inst.children)) {
    return inst.children.map(collectText).join("");
  }
  return "";
}

function textOf(tree: ReactTestRenderer, testID: string): string {
  const node = tree.root.findByProps({ testID });
  return collectText(node);
}

async function pressToggle(tree: ReactTestRenderer) {
  const node = tree.root.findByProps({ testID: "language-toggle" });
  const onPress = node.props.onPress as () => void;
  await act(async () => {
    onPress();
  });
  await flush();
}

function expectAllInLocale(tree: ReactTestRenderer, locale: "lo" | "en") {
  expect(textOf(tree, "active-lang")).toBe(locale);
  for (const s of SAMPLES) {
    expect(textOf(tree, s.testID)).toBe(s.read(strings[locale]));
  }
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe("LanguageProvider — runtime language switch", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
  });

  it("toggles representative copy across screens to English and back to Lao", async () => {
    const tree = await renderHarness();

    // Sanity: every sampled string is distinct between the two locales, so a
    // flip is genuinely observable and not a false positive on shared text.
    for (const s of SAMPLES) {
      expect(s.read(strings.lo)).not.toBe(s.read(strings.en));
    }

    // Default locale is Lao.
    expectAllInLocale(tree, "lo");

    // Toggle → English everywhere.
    await pressToggle(tree);
    expectAllInLocale(tree, "en");

    // Toggle back → Lao everywhere.
    await pressToggle(tree);
    expectAllInLocale(tree, "lo");
  });

  it("persists the English choice to AsyncStorage under the mte_language key", async () => {
    const tree = await renderHarness();

    await pressToggle(tree);

    expect(AsyncStorage.setItem).toHaveBeenCalledWith(STORAGE_KEY, "en");
    await expect(AsyncStorage.getItem(STORAGE_KEY)).resolves.toBe("en");
  });

  it("re-loads a stored English preference on the next launch", async () => {
    // Simulate a previous session having saved English.
    await AsyncStorage.setItem(STORAGE_KEY, "en");

    const tree = await renderHarness();

    expectAllInLocale(tree, "en");
  });

  it("defaults to Lao when nothing is stored", async () => {
    const tree = await renderHarness();

    expect(AsyncStorage.getItem).toHaveBeenCalledWith(STORAGE_KEY);
    expectAllInLocale(tree, "lo");
  });
});
