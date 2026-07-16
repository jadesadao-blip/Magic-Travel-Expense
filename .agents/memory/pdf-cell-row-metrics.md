---
name: PDF table row metrics
description: Shared cell metrics in reportPdf.ts keep wrapped Lao text inside row borders; how to generate real PDFs via tsx.
---
Rule: every table in `artifacts/api-server/src/lib/reportPdf.ts` (Section 2 plan, Section 3 expenses, Section 7 no-bill cert) must compute row height with `cellRowHeight()` (CELL_LINE_H=11, CELL_ASC=9, CELL_DESC=4) and draw the first line at `ctx.y - CELL_ASC`; wrapText wraps at `maxWidth - WRAP_SAFETY(3)`.

**Why:** drawing at the row-top baseline with 9pt pitch made Lao diacritics/wrapped lines cross row separator lines (Task fixed Jul 2026).

**How to apply:** any new PDF table must reuse these constants, never hardcode pitch. To render a real PDF for inspection: create `gen-tmp.mts` inside artifacts/api-server, `ln -sfn ../fonts src/fonts` first (font path resolves from src under tsx), run `npx tsx ./gen-tmp.mts`, then remove both; `npx tsx -e` fails on top-level await.

Section 1 summary: per-currency blocks come from buildPlanTable(model).totals slots (0=LAK,1=FCY,2=USD ×3), kip-equivalent line via model.convert.toLak; kip-only trips keep plain LAK layout.
