#!/usr/bin/env node
// @ts-check
/**
 * Guard against Tailwind v3 CSS-variable arbitrary-value shorthand.
 *
 * Under Tailwind v3, `origin-[--radix-popover-transform-origin]` expanded the
 * bare `--var` into `var(--var)`. Tailwind v4 dropped that shorthand: the class
 * silently generates NO CSS, which surfaces as subtle visual bugs (broken
 * pop-in animations, unsized calendar cells, uncolored chart swatches).
 * Fresh shadcn component imports commonly reintroduce the old syntax.
 *
 * This linter flags any `-[--` sequence in .ts/.tsx sources — i.e. a utility
 * arbitrary value that starts with a bare custom property instead of
 * `var(--...)`. Variable DEFINITIONS like `[--cell-size:2rem]` are fine (no
 * leading `-` before the bracket) and are not flagged.
 *
 * Fix: write `x-[var(--foo)]` instead of `x-[--foo]`.
 * See .agents/memory/tailwind-v4-arbitrary-var-syntax.md for background.
 *
 * Usage: node lint-tailwind-v3-arbitrary-var.mjs <dir> [<dir> ...]
 * Exit code 0 = clean, 1 = violations found (or a usage error).
 */
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

const V3_SHORTHAND = /-\[--/;

/** @param {string} dir @returns {Promise<string[]>} */
async function findSources(dir) {
  /** @type {string[]} */
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      out.push(...(await findSources(full)));
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

async function main() {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error("Usage: node lint-tailwind-v3-arbitrary-var.mjs <dir> [<dir> ...]");
    process.exit(1);
  }

  /** @type {{ file: string, line: number, text: string }[]} */
  const violations = [];

  for (const dir of dirs) {
    const files = (await findSources(dir)).sort();
    for (const file of files) {
      const src = await readFile(file, "utf8");
      const lines = src.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (V3_SHORTHAND.test(lines[i])) {
          violations.push({
            file: relative(process.cwd(), file),
            line: i + 1,
            text: lines[i].trim(),
          });
        }
      }
    }
  }

  if (violations.length > 0) {
    console.error(
      "Tailwind v3 CSS-variable shorthand detected — this generates NO CSS under Tailwind v4.",
    );
    console.error("Rewrite `x-[--foo]` as `x-[var(--foo)]`.\n");
    for (const v of violations) {
      console.error(`  ${v.file}:${v.line}  ${v.text}`);
    }
    console.error(`\n${violations.length} violation(s) found.`);
    process.exit(1);
  }

  console.log("No Tailwind v3 arbitrary-value CSS-variable shorthand found.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
