---
name: Trip form auto-row deletion & edit room matching
description: Rules for the web trip form recompute effect — deletion signals and edit-mode room amount restoration.
---

Rule 1: In the trip-form recompute effect, "row absent in the previous recompute" must NEVER be treated as "user deleted it". Only explicit `deletedAutoKeysRef` markers (set in updateBlock when a user removes an auto row, keyed by participant id) suppress re-adding a traveller's auto row.
**Why:** a traveller with no applicable rate yet (e.g. L8 president added while domestic, before overseas rates load) has no row at that moment; the old prevNames absence heuristic then permanently suppressed the row, silently saving plans missing hundreds of USD.
**How to apply:** any new "keep deleted" logic must go through the explicit marker set; prevNames ref exists only to clear markers when a participant leaves the roster.

Rule 2: Edit prefill rebuilds accommodation rows with fresh UUIDs and no roomOccupantIds, so the !sameSet international branch re-runs autoAssignRooms. Saved amounts must be carried by a name-based second pass: sorted occupant userNames key vs sorted names parsed from the saved sub-item label — before the orphan even-redistribution fallback.
**Why:** without it, edits flattened distinct room amounts (446/167/159 → 257.33×3).
**How to apply:** if room identity ever needs to survive duplicate participant names, persist occupant userIds in plan rows instead of relying on labels.
