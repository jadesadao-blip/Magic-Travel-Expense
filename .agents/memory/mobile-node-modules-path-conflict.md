---
name: Mobile artifact /node_modules path conflict
description: Mobile artifact.toml had /node_modules/ in its service paths, hijacking Vite pre-bundled dep requests and causing white screen on the web app.
---

## Rule
The mobile artifact's service paths must NOT include the bare `/node_modules/`. Use the MORE SPECIFIC `/node_modules/.pnpm/` instead to fix the mobile-canvas white screen without hijacking the web app: `paths = [ "/mobile/", "/node_modules/.pnpm/" ]`.

**Why:** Two opposite white-screen failures share this prefix.
- Bare `/node_modules/` breaks the WEB app: the Replit proxy routes ALL `/node_modules/...` to Metro, but Vite pre-bundles deps to `/node_modules/.vite/deps/*.js`; those then hit Metro, which returns HTML → browser rejects HTML-as-ES-module → web app white screen.
- Conversely, the MOBILE canvas ("Simulate on Web" iframe at proxy `/mobile/`) white-screens because Expo's dev SPA HTML references its entry bundle at a path-absolute `/node_modules/.pnpm/.../entry.bundle` (NOT under `/mobile/`). With no claim, that request falls through to the web app (catch-all `/`) → HTML-as-script → mobile white screen.

The fix is longest-prefix routing: claim `/node_modules/.pnpm/` for mobile. Expo/Metro emits its bundle under `/node_modules/.pnpm/`, while Vite emits `/node_modules/.vite/deps/` — different sub-prefixes, so `.pnpm/` routes to Metro and `.vite/deps/` still routes to the web app. Verified: web `/node_modules/.vite/deps/react.js` stays 200 JS, and `/node_modules/.pnpm/...entry.bundle` returns the 14MB Metro bundle.

**What does NOT work (don't retry):**
- Dev-only path scoping: `paths` under `[services.development]` passes `verifyAndReplaceArtifactToml` validation but the router IGNORES it — paths are only honored at the `[[services]]` (service) level, which applies to BOTH dev and prod.
- `experiments.baseUrl` (app.json): in DEV it only adds a `transform.baseUrl=` query param; it does NOT prefix the bundle script src NOR the in-bundle asset URLs. Useless for routing.
- Claiming `/assets/`: the PROD web app serves its built JS/CSS at `/assets/*` (vite `entryFileNames: "assets/[name]-[hash].js"`), so a service-level `/assets/` claim breaks production web. Do NOT claim it.

**Resolved residual (app-owned images in canvas):** mobile app-owned images used to route to `/assets/?unstable_path=...` and render broken in the `/mobile/` proxy iframe (the prod-unsafe `/assets/` claim was off-limits). Fix without any routing/`/assets/` change: inline the image as a base64 data URI on web only via platform-resolved modules — `assets/appIcon.ts` (native) does `require("./icon.png")`, `assets/appIcon.web.ts` exports `{ uri: "data:image/png;base64,..." }`. Metro resolves `.web.ts` automatically when bundling platform=web, so no HTTP asset request is made on web; native is unchanged. Downsize the source PNG first (icon.png was 1.1MB → resized to 200px ≈48KB ≈64KB base64) so the bundle isn't bloated. Verify with `expo export --platform web` then grep the entry bundle for the data-URI prefix and confirm 0 `unstable_path=...icon.png` refs.

**How to apply:** Edit via `verifyAndReplaceArtifactToml` (temp file + replace), never in place. After changing paths, restart the mobile workflow so the router reloads; verify BOTH apps via curl through `$REPLIT_DEV_DOMAIN` (bundle → Metro JS, web `/` and `/node_modules/.vite/deps/*` → web app). The `screenshot` app_preview tool for mobile uses the expo dev domain (bypasses the proxy), so it does NOT exercise the `/mobile/` proxy path — verify the proxy path with curl.
