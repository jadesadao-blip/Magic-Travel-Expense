---
name: Mobile artifact /node_modules path conflict
description: Mobile artifact.toml had /node_modules/ in its service paths, hijacking Vite pre-bundled dep requests and causing white screen on the web app.
---

## Rule
The mobile artifact's service paths must NOT include `/node_modules/`. Keep only `/mobile/`.

**Why:** When `paths = ["/mobile/", "/node_modules/"]` is set on the Expo artifact (port 8099), the Replit proxy routes ALL `/node_modules/...` requests to the Expo Metro dev server. Vite pre-bundles dependencies to `/node_modules/.vite/deps/react_jsx-dev-runtime.js` etc. — those requests then go to Metro, which returns HTML (its splash/loading page) instead of JavaScript. The browser enforces strict MIME type checking for ES module scripts and rejects the HTML response, leaving the web app as a permanent white screen.

**How to apply:** If the web app ever shows a blank/white screen with "Failed to load module script: text/html" in the console, check all artifact.toml `paths` arrays for a `/node_modules/` entry. Remove it from the mobile artifact.

Correct mobile artifact paths: `paths = [ "/mobile/" ]`

**Recurrence note:** This has regressed at least twice — `/node_modules/` keeps getting re-added to the mobile artifact to fix a mobile-canvas white screen, which then breaks the web app. NEVER add `/node_modules/` to the mobile paths; find another fix for the mobile canvas issue. Edit via `verifyAndReplaceArtifactToml` (temp file + replace), not in place, then restart the `artifacts/expense-tracker: web` workflow.
