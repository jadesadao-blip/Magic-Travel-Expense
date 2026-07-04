---
name: Expense modal per-person picker (flight/visa/transport)
description: Why flight/visa/travel expenses get a participant name picker in ExpenseEntryModal and how the description is auto-derived.
---

In the actual-expense entry modal, the "description / sub-item" field is REQUIRED for ordinary categories. Flight (ຄ່າປີ້ຍົນ), visa (ຄ່າວີຊາ) and transport (ຄ່າເດີນທາງ) expenses are per-person, so the modal shows a participant multi-select (with a "record everyone" / select-all toggle) instead of forcing free-text. When the description is blank, it is auto-derived as `${categoryName} — name1, name2` from the picked travellers, which satisfies the required-description validation.

**Why:** Users reported they could not save flight/travel expenses (validation: "string must contain at least 1 character" on `description`) and had no way to record whose ticket it was or log everyone in one entry.

**How to apply:** Category detection is keyword-based (isPersonPick), explicitly excluding accommodation and advance-cash (which have their own pickers). The picker reuses the accommodation `roomOccupants` state. Switching category resets the selection.

**SUPERSEDED (per-person actual fix):** flight/visa person-pick entries NOW DO send `roomOccupants` plus `splitMethod:"EQUAL"` to the server (previously occupants were sent for accommodation only). This is REQUIRED — the server only builds per-person `splitDetails` (and thus per-person budget attribution) when `data.roomOccupants?.length > 0`. `roomType` remains accommodation-only and must still never leak into flight/visa payloads. See `spentbycategories-query-shape.md`.

**Mobile parity:** the mobile `AddExpenseSheet.tsx` now mirrors this — it has its own `isPersonPick`/`isAdvanceCash` helpers + `PERSON_PICK_KEYWORDS` (kept byte-identical to web's list), gates the occupant picker on accommodation OR person-pick (`showOccupantPicker`), labels it `travellersLabel` for person-pick, and sends `roomOccupants` + `splitMethod:"EQUAL"` on both create and update. If you change the web keyword list or split logic, update the mobile copy in lockstep (no shared lib for this detection).
