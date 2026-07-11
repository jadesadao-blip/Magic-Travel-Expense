---
name: Mobile test mock completeness
description: Any new hook/queryKey fn added to a shared mobile component must be added to ALL test mocks that render that component's parent page
---

## Rule
When a new hook or query-key function is added to a shared component (e.g. `ReceiptViewerModal`, `ExchangeLogSheet`, `AddExpenseSheet`), every test file that renders `TripDetailPage` (or any page that mounts the shared component) must add that function to its `jest.mock("@workspace/api-client-react", ...)` block.

**Why:**
Jest module mocks are total — any un-mocked export called at render time throws `"X is not a function"`, crashing the component tree and failing every test in that file.

**How to apply:**
- Failing symptom: `TypeError: (0 , _apiClientReact.getFooQueryKey) is not a function` with a stack trace through `ReceiptViewerModal` or another shared component.
- Files affected: `TripDetail.status-history`, `TripDetail.status-transition`, `TripDetail.transitionStatus.invalidation`, `TripDetail.delete.invalidation`, `TripDetail.listInvalidation` (and any future TripDetail* test).
- Pattern used for storage hooks: `getGetStorageObjectQueryKey: (path: string) => ["storage-object", path]` and `useGetStorageObject: () => ({ data: undefined, isLoading: false, isError: false })`.
- Same pattern applies to web vitest tests (web tests need `getGetSettlementPreviewQueryKey` in their mocks when that fn is added to invalidation callbacks).
- Also applies to UI-component mocks, not just api-client: when a page starts using a new export from a mocked module (e.g. `DialogDescription` from `@/components/ui/dialog`), every test file mocking that module must add the export or vitest throws `No "X" export is defined on the mock` for all tests in the file.
