---
name: Tailwind v4 semantic color tokens must be registered in @theme
description: Why bg-warning/text-warning rendered invisible in expense-tracker, and the rule for adding semantic colors.
---

# Semantic color utilities need @theme registration

expense-tracker web is **Tailwind v4 CSS-first** (no tailwind.config).
`artifacts/expense-tracker/src/index.css` has an `@theme` block that maps each
semantic color to a Tailwind utility, e.g. `--color-primary: hsl(var(--primary))`,
`--color-destructive: hsl(var(--destructive))`.

A semantic color defined ONLY as an HSL triple in `:root` (e.g. `--warning: 25 100% 55%`)
does NOT produce working `bg-*/text-*/border-*` utilities. It must ALSO be registered
in `@theme` as `--color-<name>` (and `--color-<name>-foreground` if used).

**Why:** `--warning` existed in `:root` but `--color-warning` was missing from `@theme`,
so `bg-warning`, `text-warning`, `border-warning` produced no color — the "Spend by
category" used-up (warn) progress bar and the "BUDGET USED UP" badge rendered
invisibly, while inline-hex dots/status text and `bg-primary` bars showed fine.

**How to apply:** when a component uses `bg-<token>`/`text-<token>` and it renders
colorless, check that `--color-<token>` is in the `@theme` block, not just `--warning`
in `:root`. Add both the color and its `-foreground` mapping.
