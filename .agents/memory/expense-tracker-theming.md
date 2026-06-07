---
name: Expense-tracker theming
description: How theming/design-system changes work in the expense-tracker react-vite artifact
---

The `expense-tracker` artifact uses shadcn/ui with HSL CSS-variable tokens in `src/index.css`. There is **no runtime `.dark` class toggle** — the active theme is whatever `:root` defines.

**Rule:** To switch the whole app to a new look (e.g. dark-mode-first), edit the `:root` token block directly rather than adding a `.dark` toggle. Also mirror the same values into the `.dark` block for safety.

**Why:** A `.dark` class is never applied anywhere, so styling only `.dark` has zero effect; `:root` is the single source of truth.

**Sharp corners globally:** Tailwind v4 `rounded-xl`/`rounded-2xl`/etc. are generated from `--radius-*` vars in the `@theme inline` block. Override `--radius-sm/md/lg/xl/2xl/3xl` there to reshape every `rounded-*` utility at once. `rounded-full` is unaffected (stays circular) — good for FABs/avatars.

**Number font:** Add `--font-num` in `@theme inline` (pointing at a `--app-font-*` var in `:root`) to auto-generate a `font-num` utility; apply `font-num tabular-nums` to monetary displays.
