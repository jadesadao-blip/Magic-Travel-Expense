---
name: Radix Select programmatic value display
description: SelectValue won't refresh when value is set programmatically while the item list swaps in the same render; fix with key-remount, never SelectValue children.
---

**Rule:** When a Radix/shadcn `<Select>`'s controlled `value` is set programmatically (e.g. an edit-mode prefill effect) at the same time its `<SelectItem>` list is swapped (conditional item sets), the closed trigger keeps showing the placeholder even though the value/state is correct (the hidden bubble `<select>` holds it). Fix by keying the `<Select>` on the discriminator that swaps the item list (`key={destType}`) so it remounts with the value present at mount.

**Why:** Radix registers item text at mount; a value change while the item set is replaced in the same render leaves SelectValue's display node stale. Bit the trip-edit destination picker (web expense-tracker): saved country looked "cleared" on Edit Plan although state and PATCH payload were correct.

**How to apply:** Any Select whose options depend on another piece of state that is restored together with the value (prefill/edit flows). Do NOT "fix" it by rendering explicit children inside `<SelectValue>` — Radix portals the selected item's text into that node, and React then crashes the page with `removeChild ... not a child` (caught by ErrorBoundary). Unit tests that mock the Select cannot catch this; only a real-browser (Playwright) check does — see e2e/edit-plan-destination.spec.ts pattern.
