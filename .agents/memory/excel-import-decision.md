---
name: Excel import of expenses — deliberately left out
description: Product decision (July 2026) to NOT offer Excel/.xlsx import of expenses; feature removed as dead code and intentionally kept out.
---
# Excel import of expenses — deliberately left out

**The rule:** The web app does not offer Excel (.xlsx) import of expenses. A fully built but never-reachable import dialog (upload → preview trip/categories/expenses → import) was removed as dead code, and the user decided (July 11, 2026) to leave it out for now — "not sure, revisit later."

**Why:** The feature was never wired into any page, so no user ever depended on it. The user did not confirm a finance-team need for bulk spreadsheet import.

**How to apply:**
- Do NOT rebuild or re-expose Excel import unless the user explicitly asks for it again.
- If it is revisited, restore from git history rather than rewriting: the deleted files are
  `artifacts/expense-tracker/src/components/ImportExcelModal.tsx`, `src/lib/excelImport.ts`,
  and i18n strings `src/i18n/strings/modalImport.ts` + `libExcel.ts`. Find the deleting commit with
  `git log --diff-filter=D -- artifacts/expense-tracker/src/components/ImportExcelModal.tsx` and read the parent revision (~450 lines each; both were verified recoverable).
- If restored, it must get a visible entry point (trips list or dashboard), i18n for both locales, and tests.
