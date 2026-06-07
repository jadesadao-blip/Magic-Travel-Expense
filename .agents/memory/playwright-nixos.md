---
name: Playwright on Replit NixOS
description: System libs needed for Playwright chromium to launch, and how to run the suite reliably.
---

# Playwright + chromium on this Replit (NixOS)

Chromium downloaded by Playwright fails to launch with "missing shared libs"
until the native deps are installed via the package-management
`installSystemDependencies` tool (NOT apt). Needed set (chromium): glib, nss,
nspr, atk, at-spi2-atk, at-spi2-core, cups, dbus, libdrm, libxkbcommon, mesa,
expat, pango, cairo, alsa-lib, gtk3, gdk-pixbuf, the relevant `xorg.*` libs,
libxshmfence, libgbm. After that chromium launches headless fine.

**Running the suite:** direct `playwright test` to stdout sometimes produced no
output / a bad exit; running with `timeout <n> node_modules/.bin/playwright test
--workers=1 > /tmp/e2e.log 2>&1` then tailing the log is reliable.

**Config note:** the playwright config is ESM — use `import.meta.dirname`, not
`__dirname`, in spec/config files.

**Browser cache** lives at `.cache/ms-playwright` (gitignored via `.cache/`).
