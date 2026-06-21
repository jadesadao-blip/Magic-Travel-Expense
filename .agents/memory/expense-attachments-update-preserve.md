---
name: Expense attachments update preserve
description: Why EditExpenseModal must omit attachments unless changed when patching an expense
---

The expense update route does delete-then-reinsert of ALL attachment rows whenever
`data.attachments` is present (`if (data.attachments) { delete by expenseId; if length>0 insert }`).
So any non-undefined value (including a single-element array or `[]`) replaces the entire set.

**Rule:** the edit form must send `attachments: undefined` unless the user actually
changed the set; otherwise send the FULL array of every attachment to keep
(`[]` intentionally clears all).

**Why:** the create form supports multiple attachments (image/PDF, max 5). If the
edit form sent only the first/single attachment, saving any unrelated field would
silently DROP the extra attachments. Track a `dirty` flag and only send the array
when set membership changed.

**How to apply:** in EditExpenseModal, initialize attachments from
`expense.attachments` (preview via `storageUrl(fileUrl)`), set a dirty flag on every
add/remove, and at submit do `attachments: dirty ? items.map(a=>a.attachment) : undefined`.
