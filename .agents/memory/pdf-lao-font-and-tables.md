---
name: PDF Lao font + table layout
description: Gotchas for the api-server Lao PDF export (pdf-lib) — bold font glyph coverage, Lao diacritic header spacing, pagination-aware table headers.
---

- **Report font is a MERGED Phetsarath OT (Jul 2026):** `artifacts/api-server/fonts/PhetsarathOT-{Regular,Bold}.ttf` are Google-Fonts Phetsarath merged (fontTools.merge) with Noto Sans Lao Latin glyphs and renamed to family "Phetsarath OT" — stock Phetsarath has NO Basic Latin letters (only digits/punct/Lao). Never swap in a raw Phetsarath file. Excel styled cells name "Phetsarath OT". Old Noto TTFs deleted.
- **Bold font tofu:** if tofu appears in bold labels, check glyph coverage of the font file (fontkit `hasGlyphForCodePoint`), not the code. Vietnamese extended Latin (ề ở ắ …) has never been covered — pre-existing parity, not a regression.
- **Lao diacritics need extra header clearance:** stacked Lao tone marks extend well above Latin cap height; a 18pt gap under a 16pt-high table header bar overlaps the first data row. Use ≥26pt (`ctx.y -= 26`) after table header bars.
- **Tables must redraw headers on page break:** row loops using `ensureSpace` per row silently start rows at the top of a new page without a column header. Pattern: wrap header draw in a function, and before each row do `if (ctx.y - rowH < MARGIN) { ensureSpace(ctx, PAGE_HEIGHT); drawHeader(); }`. Regression test counts header-only strings (e.g. "ໃບບິນ") in drawnTexts ≥ 2 with 150 rows.
- **Generating a sample PDF from bash:** font path is dist-relative; `ln -sfn ../fonts artifacts/api-server/src/fonts`, run a `.mts` script via `npx tsx` inside the package dir, then remove symlink. Render with `pdftoppm -png -r 100`.
