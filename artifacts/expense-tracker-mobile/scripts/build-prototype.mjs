#!/usr/bin/env node
/**
 * Builds a static web bundle of the app for GitHub Pages.
 *
 * Usage:
 *   node scripts/build-prototype.mjs                 # served from /
 *   EXPO_BASE_URL=/my-repo node scripts/build-prototype.mjs
 *
 * Output: dist/
 *
 * Three things this does beyond `expo export`:
 *
 *  1. SPA FALLBACK. GitHub Pages has no rewrite rules, so a visitor opening
 *     `/proto` directly gets a 404 — the file does not exist, the route is
 *     resolved client-side. Copying `index.html` to `404.html` makes Pages
 *     serve the app for any unknown path, which then routes correctly.
 *
 *  2. NO JEKYLL. Pages runs Jekyll by default, and Jekyll ignores directories
 *     beginning with an underscore — which is exactly where Expo puts every
 *     bundle (`_expo/`). Without `.nojekyll` the site loads a blank page.
 *
 *  3. LANDING REDIRECT. The app's root route is the sign-in screen, which
 *     needs Clerk and an API. For a shared prototype the useful entry point is
 *     `/proto`, so the root gets a tiny redirect page.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(projectRoot, "dist");

const rawBase = process.env.EXPO_BASE_URL ?? "/";
/** Normalised to either "" (domain root) or "/segment" — never a trailing slash. */
const base = rawBase === "/" ? "" : `/${rawBase.replace(/^\/+|\/+$/g, "")}`;

console.log(`[prototype] base path: ${base || "(root)"}`);

fs.rmSync(distDir, { recursive: true, force: true });

// Run the CLI's JS entry under the current Node rather than going through the
// `expo` shell shim: Node refuses to spawnSync a Windows `.cmd` without a
// shell, and resolving the real entry avoids depending on PATH at all.
const expoCli = path.join(projectRoot, "node_modules", "expo", "bin", "cli");
if (!fs.existsSync(expoCli)) {
  console.error(`[prototype] Expo CLI not found at ${expoCli} — run pnpm install first.`);
  process.exit(1);
}

execFileSync(
  process.execPath,
  [expoCli, "export", "--platform", "web", "--output-dir", "dist"],
  {
    cwd: projectRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      EXPO_BASE_URL: base || "/",
      // Skip the CLI's network fetch of the bundled-native-modules list; it
      // is irrelevant to a web export and fails closed in CI sandboxes.
      EXPO_OFFLINE: process.env.EXPO_OFFLINE ?? "1",
      CI: "1",
    },
  },
);

const indexPath = path.join(distDir, "index.html");
if (!fs.existsSync(indexPath)) {
  console.error("[prototype] expo export produced no index.html — aborting.");
  process.exit(1);
}

// 1 + 2: make GitHub Pages serve a client-routed SPA.
fs.copyFileSync(indexPath, path.join(distDir, "404.html"));
fs.writeFileSync(path.join(distDir, ".nojekyll"), "");

// 3: root redirect to the prototype.
const target = `${base}/proto`;
fs.writeFileSync(
  indexPath,
  `<!doctype html>
<html lang="lo">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Magic Travel Expense — ຕົວຢ່າງລະບົບ</title>
    <meta http-equiv="refresh" content="0; url=${target}" />
    <script>window.location.replace(${JSON.stringify(target)});</script>
  </head>
  <body style="font-family: system-ui; padding: 24px">
    <p>ກຳລັງເປີດຕົວຢ່າງລະບົບ… <a href="${target}">ກົດນີ້ຖ້າບໍ່ໄປອັດຕະໂນມັດ</a></p>
  </body>
</html>
`,
);

console.log(`[prototype] done — dist/ ready, entry redirects to ${target}`);
