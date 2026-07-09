---
name: Playwright on Replit NixOS
description: System libs needed for Playwright chromium to launch, and how to run the suite reliably.
---

# Playwright + chromium on this Replit (NixOS)

## Preferred approach: use the Nix-installed system Chromium

The Nix environment ships Chromium at `chromium-browser` (on PATH). Playwright's
**downloaded** binary crashes immediately (SIGSEGV / `pthread_create: Resource
temporarily unavailable`) due to missing shared libs in the Nix sandbox.

**Fix:** configure playwright.config.ts to detect and use the system binary:

```ts
import { execSync } from "child_process";

function systemChromiumPath(): string | undefined {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (envPath) return envPath;
  try {
    const p = execSync("which chromium-browser 2>/dev/null", { encoding: "utf8" }).trim();
    return p || undefined;
  } catch { return undefined; }
}
const chromiumExecutablePath = systemChromiumPath();
```

Then in the project `use`:
```ts
launchOptions: {
  ...(chromiumExecutablePath ? { executablePath: chromiumExecutablePath } : {}),
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
},
```

Also set `workers: 1` at the top level of `defineConfig` (parallel workers
exhaust the thread/fd limit).

## Fallback: install system deps (old approach)

If you can't use the system browser, install native deps via
`installSystemDependencies` (NOT apt): glib, nss, nspr, atk, at-spi2-atk,
at-spi2-core, cups, dbus, libdrm, libxkbcommon, mesa, expat, pango, cairo,
alsa-lib, gtk3, gdk-pixbuf, the relevant `xorg.*` libs, libxshmfence, libgbm.

## Running the suite reliably

```bash
timeout <n> node_modules/.bin/playwright test --workers=1 > /tmp/e2e.log 2>&1
```

Direct stdout sometimes produces no output / bad exit; capturing to a log file
is reliable. Piping to `| tail` buffers everything until the end, so a `timeout`
kill yields ZERO output even though tests ran — redirect to a file, don't pipe.

Before running, confirm the API server is *actually listening* (`curl
localhost:8080/` → any HTTP code, not `000`). A workflow that shows FAILED with
`EADDRINUSE` is NOT serving — it means a stale process held the port and the
real server never bound; kill stale `dist/index.mjs` procs and restart the
workflow first, or every spec hangs waiting on the API.

## Config notes

- Config is ESM — use `import.meta.dirname`, not `__dirname`.
- Browser cache lives at `.cache/ms-playwright` (gitignored via `.cache/`).

## Settings page data-testid for role

The `dev-login.spec.ts` tests check `getByTestId("text-user-role")` and expect
`"(Employee)"` / `"(Manager)"` / `"(Finance)"`. The settings page must include
a `data-testid="text-user-role"` element with the English role name inside an
`sr-only` span (Lao label is the visible text; English is for e2e selectors).
