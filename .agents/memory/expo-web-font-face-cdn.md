---
name: Expo web Lao font rendering
description: Why Lao text falls back to system serif on Expo web preview, and the @font-face composition fix that forces Noto Sans Lao.
---

# Expo web Lao font serif fallback

Lao text rendered as a system serif on the mobile artifact's **web preview**, not Noto Sans Lao. Two independent causes:

1. **Dev shell doesn't run `app/+html.tsx`.** The Metro dev server serves its own generated HTML (`<html lang="en">` + Vite client); `+html.tsx` (which could embed fonts / set `lang="lo"`) is used **only** by the production static export. expo-font's runtime `FontFace` loader is also unreliable inside the sandboxed preview iframe, so `useFonts` fonts often never register on web → Lao falls back to system serif.
2. **Inter has no Lao glyphs.** Mixed Lao+Latin surfaces (e.g. the login "ເຂົ້າສູ່ລະບົບ (Sign In)" button) are styled with `Inter_*` families. Even once real fonts load, Lao codepoints in an Inter-styled element fall back to the *system* Lao font — which is serif on some machines, sans on others (non-deterministic).

## Fix (both handled in `constants/webFonts.ts`)
- Build `FONT_FACE_CSS` from real `@font-face` rules using **exact RN-web family names** (`NotoSansLao_400Regular`, `Inter_700Bold`, …) pointing at **version-matched jsDelivr TTFs** (`@expo-google-fonts/noto-sans-lao@0.4.2`, `inter@0.4.0`; CORS `*`, `font-display:swap`). RN-web maps `fontFamily` straight to CSS `font-family`, so the names must match byte-for-byte.
- `injectWebFonts()` injects this once into `document.head` at runtime (id-guarded, DOM-gated so it's a native no-op); called web-only from `_layout.tsx`. This is what actually fixes the **dev preview** (which never runs `+html.tsx`). `+html.tsx` embeds the same CSS with the **same style id** for production, so the runtime guard skips re-injecting.
- **Lao-via-Inter composition:** for each Inter weight declare a SECOND `@font-face`, same family name, `unicode-range: U+0E80-0EFF`, `src` = matching Noto Sans Lao weight. CRITICAL: the base Inter faces must ALSO get an explicit **Latin** `unicode-range` — otherwise they default to all codepoints, still claim the Lao range, and the browser keeps rendering Lao with the glyphless Inter face (system fallback) instead of the Noto sub-face. Non-overlapping ranges = clean composition: Latin→Inter, Lao→Noto.

**Why:** relying on the browser's default Lao fallback is non-deterministic (serif vs sans per OS); forcing Noto via @font-face guarantees consistent Lao rendering everywhere.

## Verifying font composition (glyph-level, not computed style)
`getComputedStyle().fontFamily` only reports the CSS family name (still `Inter_700Bold`) — it does NOT reveal which glyph face rendered. Prove composition with canvas `measureText`: measure a Lao string width under `Inter_700Bold` vs `NotoSansLao_700Bold` vs generic `serif`/`sans-serif`. If composition works, the Inter width **equals** the Noto width and differs from the generics. (`document.fonts.check()` is unreliable with unicode-range subsets — use `.load()` + measureText.)

Headless chromium for this lives at `../../.cache/ms-playwright/chromium-*/chrome-linux64/chrome`; import playwright via its `.pnpm` path (plain `import "playwright"` doesn't resolve from the mobile package); launch with `--disable-gpu --disable-software-rasterizer --disable-dev-shm-usage`; target raw Metro at `http://localhost:8099/`.
