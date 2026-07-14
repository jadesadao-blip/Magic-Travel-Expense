---
name: Expo web icon font + global default font
description: Why @expo/vector-icons render as tofu and unstyled Text renders serif on the web preview, and how the fix is applied/verified.
---

# Feather icons tofu on web

`constants/webFonts.ts` injects `@font-face` rules for the sandboxed web preview
(expo-font's runtime FontFace loader is unreliable inside the iframe). It only
covered the text families (Noto Sans Lao + Inter), so every `@expo/vector-icons`
**Feather** glyph rendered as a tofu box (□) on web — the `Feather` face was
never declared.

**Fix:** add a `@font-face` with `font-family:"Feather"` (the literal RN-web
family name for the Feather set) pointing at the version-matched TTF on jsDelivr
(`@expo/vector-icons@<installed version>/build/vendor/react-native-vector-icons/Fonts/Feather.ttf`),
`font-display:block` so icons stay blank (not tofu) during the brief load.
**Why:** keep `VECTOR_ICONS_VERSION` in lockstep with the installed package so the
glyph map matches the TTF.

# Unstyled Text renders serif — web only

React Native does **not** cascade `fontFamily` like CSS. A `<Text>` with no
explicit family (or a `style` that omits `fontFamily`) falls back to the platform
default — which on **web** is a serif (Times). On native the default is already a
sans-serif, so there is no serif bug there.

**Fix:** `constants/defaultFont.ts` monkey-patches `RNText`/`RNTextInput`'s
`.render` to prepend `{fontFamily: "NotoSansLao_400Regular"}` *behind* the
component's own style (explicit fonts still win). Installed at module load in
`app/_layout.tsx` **only when `Platform.OS === "web"`**.
**Why web-only:** patching Text on native overrides nested weight inheritance for
no benefit (native isn't serif). Guarding on web also makes it a no-op in jest.
**How to verify:** headless chromium against raw Metro `http://localhost:8099/`
(login screen has Lao text, no auth needed); use canvas `measureText` to prove
Lao composes to a non-serif width, and read `document.getElementById("app-web-font-faces").textContent`
for the injected faces (`document.fonts.check('16px "Feather"')` alone gives
false positives).

# Nested Text crashes the web patch

A `<Text>` nested inside another `<Text>` renders as a **raw DOM `<span>`** on
react-native-web — its style is already flattened to a plain CSS object. The
`patchedRender` in `defaultFont.ts` used to wrap every returned element's style
in an array, which react-dom rejects on raw DOM nodes ("Failed to set an
indexed property [0] on 'CSSStyleDeclaration'") → full ErrorBoundary crash of
whatever screen contains the nested Text (this took down the OnboardingGate
step-2 form).

**Fix:** `patchedRender` now returns elements with a string `type` untouched —
raw DOM spans inherit font-family from their styled parent via the normal CSS
cascade, so no wrapping is needed.
**How to apply:** any future render-patching of RN components must skip
string-typed (raw DOM) elements; verify nested-Text screens on the Metro web
bundle, not just native.

# Metro CI mode does not hot-reload

The expo workflow runs Metro with `CI=true` → "reloads are disabled". Editing
`constants/webFonts.ts` (or anything bundled) does **not** take effect on a fresh
page load — Metro serves the bundle it built at startup. You must **restart the
expo workflow** to rebundle. Symptom of stale bundle in the font diagnostic:
`fontFacesCount` unchanged and the new `@font-face` missing from the injected CSS.

# Cloning style onto Text's wrapper is silently discarded

On web, top-level `<Text>`'s patched render returns a TextAncestorContext
Provider (sometimes wrapping a LocaleProvider) around the raw DOM `<div>` —
cloning a `style` prop onto those wrappers is a no-op, so the original
array-style clone never actually delivered the default font at top level.
**Fix:** `patchHostDescendant` in `defaultFont.ts` walks the single-child
wrapper chain (depth-limited) and merges `{fontFamily, ...existing}` as a
PLAIN OBJECT onto the host element (never an array → CSSStyleDeclaration
crash impossible; explicit fontFamily in the flattened style wins). Nested
spans (string-typed render results) stay untouched and inherit via CSS.
**Pinned by:** `__tests__/defaultFont.test.tsx` (jsdom + react-dom +
react-native-web via jest.mock) — nested-Text no-crash, top-level font
applied, explicit font wins. Full chromium (`chromium-*/chrome-linux64/chrome`
from the playwright cache) works for live checks; the headless-shell binary
SIGSEGVs on this host.
