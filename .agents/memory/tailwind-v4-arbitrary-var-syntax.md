---
name: Tailwind v4 arbitrary CSS-var syntax
description: v3-style `max-h-[--var]` silently generates NO css in Tailwind v4; Radix Select content overflowed the viewport because of it.
---

Rule: in this Tailwind v4 (CSS-first) project, arbitrary values referencing CSS variables must use `var(...)` — `max-h-[var(--radix-select-content-available-height)]` — never the v3 shorthand `max-h-[--radix-...]`, which Tailwind v4 treats as invalid and emits nothing.

**Why:** the shadcn `ui/select.tsx` shipped with the v3 shorthand. The generated CSS was missing, so Radix Select popper content had no max-height, overflowed a 720px viewport, flipped upward and rendered at negative y (off-screen). In Playwright this shows up as an endless `element is outside of the viewport` click retry on options that "resolved" fine. Fixed in `ui/select.tsx` and `ui/context-menu.tsx` (max-h). Cosmetic `origin-[--radix-*]` shorthands remain in several ui components (animation origin only, harmless).

**How to apply:** if a Radix/shadcn popover-like layer misbehaves (overflow, wrong position, e2e "outside of viewport" loops), grep for `\[--` in its component classes first. When adding shadcn components, convert any `[--var]` arbitrary values to `[var(--var)]`. An automated guard (`scripts/lint-tailwind-v3-arbitrary-var.mjs`, wired into the expense-tracker and mockup-sandbox `check` scripts) now fails on any `-[--` shorthand in those artifacts' src trees; variable DEFINITIONS like `[--cell-size:2rem]` are still allowed.

Related gotcha: e2e specs asserting "no `[aria-hidden] svg` on page" break because external pages render a decorative aria-hidden TravelBackground; scope such assertions with a testid (e.g. `flag-watermark` on the create-form flag).
