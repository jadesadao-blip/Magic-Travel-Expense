---
name: Report test mock contract
description: What any test mocking ../lib/reportModel or rendering reports must now provide
---
Rule: any test that mocks `../lib/reportModel` for PDF or Excel report rendering must supply `totals: {budgetLak, actualLak, remainingLak}`, `fcy`, and `buildPlanTable: () => ({sections: [], totals: [0×9]})` (or spread `importOriginal()`), plus `vi.mock("../lib/receiptImages")` returning `{images: [], skipped: []}`.

**Why:** buildPlanTable in reportModel is the single source of truth consumed by both reportPdf Section 2 and reportExcel's plan sheet; both exporters also fetch receipt images. Wholesale mocks without these fields fail with `buildPlanTable is not a function` or undefined totals.

**How to apply:** when adding a new report test file or a new reportModel-consumed helper, update every existing wholesale mock. pdf-lib drawText opts are `{size, font, color}` only — bold means `font: boldFont`, `bold: true` is invalid.
