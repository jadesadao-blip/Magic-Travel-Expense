#!/usr/bin/env node
// Guard: keep the generated API-type libraries' compiled output (dist/) in sync
// with their source (src/).
//
// Why this exists:
//   `lib/api-client-react` and `lib/api-zod` are hand-maintained generated
//   packages. Downstream artifacts (web + mobile + api-server) consume them
//   through TypeScript project references, which resolve to each package's
//   compiled `dist/` declarations -- NOT its `src/`. `dist/` is a gitignored
//   build artifact, so any edit to `src/` that isn't followed by a rebuild
//   leaves `dist/` stale. The staleness then shows up as confusing type errors
//   inside an unrelated artifact (e.g. the mobile typecheck) instead of where
//   the real problem is.
//
// What this does:
//   Rebuilds the two generated libs and reports, clearly and at the
//   workspace level, whether their `dist/` was out of sync with `src/`. Run it
//   as the first step of the workspace-wide check so staleness is surfaced (and
//   fixed) before downstream artifact checks run against stale declarations.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const PACKAGES = [
  { name: "lib/api-client-react", dir: join(repoRoot, "lib/api-client-react") },
  { name: "lib/api-zod", dir: join(repoRoot, "lib/api-zod") },
];

// Hash the compiled declaration output deterministically. `.tsbuildinfo` is an
// incremental-build cache that is not deterministic, so it is excluded.
function hashDist(distDir) {
  if (!existsSync(distDir)) return null;
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(".d.ts") || entry.name.endsWith(".d.ts.map")) {
        files.push(full);
      }
    }
  };
  walk(distDir);
  if (files.length === 0) return null;
  files.sort();
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(relative(distDir, file));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function tscBin() {
  const local = join(repoRoot, "node_modules/.bin/tsc");
  return existsSync(local) ? local : "tsc";
}

const before = PACKAGES.map((pkg) => ({
  ...pkg,
  hash: hashDist(join(pkg.dir, "dist")),
  existed: existsSync(join(pkg.dir, "dist")),
}));

console.log("[check-generated-types] rebuilding generated API-type libs...");
try {
  execFileSync(tscBin(), ["-b", ...PACKAGES.map((p) => p.name)], {
    cwd: repoRoot,
    stdio: "inherit",
  });
} catch {
  console.error(
    "\n[check-generated-types] ERROR: the generated libs failed to compile.\n" +
      "Fix the type errors in lib/api-client-react/src or lib/api-zod/src above.",
  );
  process.exit(1);
}

const staleNames = [];
for (const pkg of before) {
  const afterHash = hashDist(join(pkg.dir, "dist"));
  if (!pkg.existed || pkg.hash === null || pkg.hash !== afterHash) {
    staleNames.push(pkg.name);
  }
}

if (staleNames.length > 0) {
  console.error(
    "\n[check-generated-types] Stale generated API types detected and rebuilt:\n" +
      staleNames.map((n) => `  - ${n}/dist was out of sync with ${n}/src`).join("\n") +
      "\n\nThese packages are consumed downstream through their compiled dist/, so a\n" +
      "stale dist/ silently breaks unrelated artifact typechecks (e.g. the mobile\n" +
      "build). The dist/ has now been regenerated. Re-run the check to verify.\n" +
      "Tip: run `pnpm run typecheck:libs` after editing any generated lib src.",
  );
  process.exit(1);
}

console.log("[check-generated-types] generated API types are in sync. ✓");
