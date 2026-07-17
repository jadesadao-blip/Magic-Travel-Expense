import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs lint engine without type declarations
import { findMatcherViolations } from "../../lint-perdiem-matcher.mjs";

const violations = (src: string) =>
  findMatcherViolations(src) as { line: number; text: string }[];

describe("lint-perdiem-matcher engine", () => {
  it("flags a regex-literal copy of the 70% suffix stripper", () => {
    const src = `const name = item.description.replace(/ · 70%$/, "");`;
    expect(violations(src)).toHaveLength(1);
  });

  it("flags string-matcher operations against the 70% marker", () => {
    expect(violations(`if (label.endsWith(" · 70%")) doThing();`)).toHaveLength(1);
    expect(violations(`const bare = s.split(" · 70%")[0];`)).toHaveLength(1);
    expect(violations(`const re = new RegExp("70%$");`)).toHaveLength(1);
  });

  it("does NOT flag building the label by concatenation", () => {
    const src = `const femaleLabel = isReduced ? " · 70%" : "";
const description = name + femaleLabel;`;
    expect(violations(src)).toHaveLength(0);
  });

  it("does NOT flag comments mentioning 70%", () => {
    const src = `// strips the " · 70%" marker via .replace() upstream
const x = 1;`;
    expect(violations(src)).toHaveLength(0);
  });

  it("honours the perdiem-matcher-allow marker on the same line", () => {
    const src = `expect(v.includes(" · 70%")).toBe(true); // perdiem-matcher-allow: fixture`;
    expect(violations(src)).toHaveLength(0);
  });

  it("honours the perdiem-matcher-allow marker on the line above", () => {
    const src = `// perdiem-matcher-allow: render assertion
expect(getByDisplayValue(/· 70%/)).toBeTruthy();`;
    expect(violations(src)).toHaveLength(0);
  });

  it("reports the correct line number", () => {
    const src = `const a = 1;
const b = 2;
const bad = s.replace(/\\s*·\\s*70%\\s*$/u, "");`;
    const v = violations(src);
    expect(v).toHaveLength(1);
    expect(v[0].line).toBe(3);
  });
});
