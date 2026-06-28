---
name: User name fields (gender + first/last/nick)
description: How structured employee name fields relate to the kept fullName, and the gender precedence rule
---
Users carry `gender` (MALE/FEMALE/UNSPECIFIED) plus structured `firstName`/`lastName`/`nickName` alongside the canonical `fullName`.

**Rule — fullName is derived, not removed:** `fullName` is KEPT for backward compat and auto-composed from first+last whenever both are available; an explicit fullName is only the fallback. This composition happens on BOTH the server and the web admin form so the two never diverge.
**Why:** removing fullName is out of scope and many downstream reads still depend on it.

**Rule — stored gender is authoritative for the per-diem female rule:** female detection is strict precedence — FEMALE ⇒ female, MALE ⇒ not female, only UNSPECIFIED/null falls back to the Ms/Mrs/Miss courtesy-title heuristic.
**Why:** an explicit MALE with a name like "Ms ..." must never be reclassified female, or admin-set gender silently fails to change per-diem outcomes.
**How to apply:** keep the web budget path and the server actual path using the same precedence (see prior parity note) or the auto per-diem expense gets falsely flagged over budget.
