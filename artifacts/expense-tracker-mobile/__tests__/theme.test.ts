/**
 * Structural integrity tests for the mobile app's theme tokens.
 *
 * WHY THESE TESTS EXIST
 * ─────────────────────
 * Every screen builds its styles through a `styles(colors)` factory fed by
 * `useColors()`. That indirection means a token added to one palette but not
 * the other fails silently: the screen renders, and the missing color comes
 * through as `undefined`, which React Native quietly treats as "no color" —
 * transparent text on a transparent background. Nothing throws, and it only
 * shows up if a human happens to open that screen in that one scheme.
 *
 * These tests close that gap structurally:
 *
 *   1. SHAPE — light and dark must expose an identical key set, so no screen
 *      can read a token that exists in only one scheme.
 *
 *   2. VALIDITY — every value must parse as a color React Native accepts.
 *
 *   3. CONTRAST — the foreground/background and primary/primaryForeground
 *      pairings must clear WCAG AA (4.5:1) in both schemes. This is the check
 *      that would have caught using brand yellow as an ink in light mode.
 */

import { palettes } from "@/constants/theme";

const SCHEMES = ["light", "dark"] as const;

describe("theme palettes — shape", () => {
  it("expose identical key sets across schemes", () => {
    expect(Object.keys(palettes.light).sort()).toEqual(Object.keys(palettes.dark).sort());
  });

  it.each(SCHEMES)("%s defines a non-empty value for every token", (scheme) => {
    const empty = Object.entries(palettes[scheme])
      .filter(([, value]) => typeof value !== "string" || value.trim() === "")
      .map(([token]) => token);
    expect(empty).toEqual([]);
  });
});

describe("theme palettes — validity", () => {
  it.each(SCHEMES)("%s uses only hex or rgba() color values", (scheme) => {
    const HEX = /^#[0-9a-fA-F]{6}$/;
    const RGBA = /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*[\d.]+\s*)?\)$/;
    for (const [token, value] of Object.entries(palettes[scheme])) {
      const ok = HEX.test(value) || RGBA.test(value);
      if (!ok) throw new Error(`${scheme}.${token} is not a valid color: ${value}`);
    }
  });
});

/** Relative luminance per WCAG 2.1, for #rrggbb input. */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("theme palettes — contrast", () => {
  /**
   * Pairings that carry text. Each entry is [ink, surface]. Anything listed
   * here must stay readable; if a redesign drops one below AA, that is a real
   * accessibility regression and the test should fail rather than be relaxed.
   */
  const PAIRS: readonly (readonly [keyof typeof palettes.dark, keyof typeof palettes.dark])[] = [
    // Body and secondary copy on both canvas layers.
    ["foreground", "background"],
    ["foreground", "card"],
    ["mutedForeground", "background"],
    ["mutedForeground", "card"],
    ["subtleForeground", "card"],
    // Labels on solid fills — buttons, solid badges.
    ["primaryForeground", "primary"],
    ["destructiveForeground", "destructive"],
    ["successForeground", "success"],
    ["warningForeground", "warning"],
    ["infoForeground", "info"],
    // Semantic ink on the canvas — status text, amounts, inline warnings.
    ["primaryText", "background"],
    ["primaryText", "card"],
    ["destructiveText", "card"],
    ["successText", "card"],
    ["warningText", "card"],
    ["infoText", "card"],
    // Soft badges: tinted background carrying same-hue text.
    ["primaryText", "primarySoft"],
    ["destructiveText", "destructiveSoft"],
    ["successText", "successSoft"],
    ["warningText", "warningSoft"],
    ["infoText", "infoSoft"],
    ["accentForeground", "accent"],
    // Status labels and timeline dots, which render as ink on cards.
    ["statusDraft", "card"],
    ["statusActive", "card"],
    ["statusSubmitted", "card"],
    ["statusApproved", "card"],
    ["statusRejected", "card"],
    ["statusCleared", "card"],
  ];

  it.each(SCHEMES)("%s clears WCAG AA (4.5:1) on every text pairing", (scheme) => {
    const palette = palettes[scheme];
    const failures: string[] = [];
    for (const [ink, surface] of PAIRS) {
      const ratio = contrast(palette[ink], palette[surface]);
      if (ratio < 4.5) {
        failures.push(`${ink} on ${surface}: ${ratio.toFixed(2)}:1`);
      }
    }
    expect(failures).toEqual([]);
  });

  it("keeps the brand yellow as a fill, never as light-mode ink", () => {
    // The whole reason `primaryText` exists. If someone "simplifies" the
    // palette by pointing primaryText back at the brand yellow, this fails.
    expect(contrast(palettes.light.primary, palettes.light.background)).toBeLessThan(4.5);
    expect(contrast(palettes.light.primaryText, palettes.light.background)).toBeGreaterThan(4.5);
  });
});
