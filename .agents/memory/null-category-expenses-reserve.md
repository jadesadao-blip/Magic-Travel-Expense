---
name: Null-category expenses fold into reserve
description: Read-time handling of orphaned (category_id NULL) expenses in category spend attribution
---
Rule: attributeSpendByCategory folds expenses with categoryId NULL onto the trip's reserve budget row (first category matching isAdvanceCashCategory); if no reserve row exists they are dropped as before.

**Why:** legacy plan-edit FK SET NULL orphaned ~50 manual prod expenses; they vanished from the category table so the reserve row showed $0 spent and the grand total under-reported. Uncategorized manual spend is by definition spent from the cash on hand (the reserve). Prod data cannot be repaired directly, so the fold is a durable read-time correction.

**How to apply:** any new consumer of category spend must go through attributeSpendByCategory (shared by summary + report); never re-add a "skip null categoryId" branch. Also: the web Per Diem section has NO manual generate button anymore — per-diem is auto-generated server-side; section hides when disabled/empty (mobile still has its button as of Jul 2026).
