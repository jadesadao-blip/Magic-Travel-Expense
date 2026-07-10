---
name: Dialog geometry e2e flake
description: Playwright boundingBox on Radix dialogs can transiently report negative y mid-animation; wrap geometry asserts in expect().toPass()
---
Asserting `dialog.boundingBox()` geometry (y ≥ 0, height ≤ viewport) right after `toBeVisible()` is flaky: the Radix/shadcn open animation plus async content growth (e.g. live-rate hint) can transiently yield y ≈ -22 even though the settled layout is correct. Failure is order-dependent (which test hits the animation window varies run to run).

**Why:** `toBeVisible()` resolves before the zoom/slide-in animation and async re-layout finish; a single boundingBox snapshot races them.

**How to apply:** wrap the boundingBox assertions in `await expect(async () => { ... }).toPass({ timeout: 10_000 })` so they retry until stable. Done in both exchange-dialog phone-size tests in `mobile-viewport.spec.ts`.
