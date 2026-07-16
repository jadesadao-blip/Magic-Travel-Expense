---
name: Per-diem unnamed-row fallback rule
description: When a legacy unnamed per-diem plan row counts, and how web deletion tombstones work
---

Rule: a legacy UNNAMED per-diem plan row (subItem null) acts as a catch-all
ONLY when the plan has ZERO named per-diem rows. If any named rows exist,
they are the authoritative roster — travellers without a named row get no
auto per-diem and are omitted from report Section II.

**Why:** Users delete a traveller's named row (e.g. the president) to exclude
them; a lingering unnamed row must not resurrect them (Task #214 bug on trip
AIDC-SG-26-015).

**How to apply:** The rule now lives ONLY in @workspace/perdiem-rules
(normalizePerDiemName / stripPerDiemNameMarkers / buildPerDiemRoster);
generator, reportModel, tripData normalizeParticipantName, scripts backfill
and web new.tsx stripAutoRowSuffix all import it — never re-implement the
regex or fallback rule locally. Web side: new.tsx tracks user-deleted auto per-diem rows in
deletedAutoNamesRef (per-category name sets, " · 70%" suffix stripped);
recompute/category-switch regeneration filters against it; markers are pruned
when the traveller leaves the roster so re-adding regenerates the row.
Renaming a traveller intentionally counts as new (row regenerates).
Tombstones are NAME-keyed — duplicate display names collide (follow-up filed).
