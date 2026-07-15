---
name: PDF Lao font + table layout
description: Gotchas for the api-server Lao PDF export (pdf-lib) — bold font glyph coverage, Lao diacritic header spacing, pagination-aware table headers.
---

- **Bold font tofu:** `artifacts/api-server/fonts/NotoSansLao-Bold.ttf` originally had NO Latin glyphs (not even ":" or digits) → tofu boxes for numbers/punctuation in bold text. Replaced with the Google Fonts gstatic Noto Sans Lao Bold (full ASCII+Lao). If tofu reappears in bold labels, check glyph coverage of the font file, not the code.
- **Lao diacritics need extra header clearance:** stacked Lao tone marks extend well above Latin cap height; a 18pt gap under a 16pt-high table header bar overlaps the first data row. Use ≥26pt (`ctx.y -= 26`) after table header bars.
- **Tables must redraw headers on page break:** row loops using `ensureSpace` per row silently start rows at the top of a new page without a column header. Pattern: wrap header draw in a function, and before each row do `if (ctx.y - rowH < MARGIN) { ensureSpace(ctx, PAGE_HEIGHT); drawHeader(); }`. Regression test counts header-only strings (e.g. "ໃບບິນ") in drawnTexts ≥ 2 with 150 rows.
- **Generating a sample PDF from bash:** font path is dist-relative; `ln -sfn ../fonts artifacts/api-server/src/fonts`, run a `.mts` script via `npx tsx` inside the package dir, then remove symlink. Render with `pdftoppm -png -r 100`.
