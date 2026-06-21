---
name: Flight/visa budget wiped to 0 on plan edit
description: Why manually-entered flight/visa budget amounts silently reset to ₭0 when a trip plan is edited, and the matching contract that prevents it.
---

Flight (`ຄ່າປີ້ຍົນໄປ-ກັບ`) and visa (`ຄ່າວີຊາ`) budget rows have NO auto-calc rate — `getAutoSubItems` fills their amount purely from the matching existing sub-item (`existing?.rawAmount ?? ""`). Per-diem and accommodation survive a recompute because they recompute from rates; flight/visa do not.

**Why:** The trip-create page recompute effect regenerates per-participant rows keyed by the stable id `${p.id}-auto`. In edit-mode the prefill loads saved rows with `crypto.randomUUID()` ids (not `${p.id}-auto`), so an id-only lookup misses, `existing` is undefined, and the flight/visa amount resets to blank → saved as ₭0. This presented as "flight PLANNED BUDGET shows ₭0" in the web category summary while other USD categories were correct.

**How to apply:** Any existing-amount lookup for non-auto-calc categories (flight/visa, rate-less external guests) must match by stableId first, then fall back to participant name (`s.description === (p.userName || "—")`). Keep that fallback whenever editing the recompute effect or the edit-mode prefill in `artifacts/expense-tracker/src/pages/trips/new.tsx`. Regression tests live in `__tests__/perdiem-budget.test.ts` ("flight/visa amount preservation").
