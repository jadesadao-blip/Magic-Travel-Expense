---
name: DESIGN subagent rebuilds drop testIDs
description: After any screen rebuild by a DESIGN subagent, diff old vs new testIDs — they get silently stripped.
---
Rule: after a DESIGN subagent rebuilds an existing screen, always diff testIDs between the old (`git show HEAD:./path`) and new file and re-add any missing ones before running tests.

**Why:** the trip/new rebuild silently dropped 10+ testIDs (rate-input-*, participant-*, add-rate-btn…), breaking 18 unit tests even though lint/typecheck passed — the testid-drift lint only covers e2e specs, not jest unit tests.

**How to apply:** `git show "HEAD:./file" | grep -o 'testID=...'` vs current file, diff the sorted lists, restore removals on the equivalent new elements.
