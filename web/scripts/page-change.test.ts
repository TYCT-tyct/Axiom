import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const board = read("packages/boards/src/AxApp/regions.css");
const base = read("packages/ui/src/css/base.css");

// A console page only fades in, with no shift and no stagger (POLISH.md「换页」): whatever entrance the board's
// stylesheet gives a page's direct children names keyframes that base.css, unlayered and so outranking the board's
// layer, redefines as empty.

const unlayered = base.replace(/@layer base \{[\s\S]*?\n\}\n/, "");
const keyframes = (css: string, name: string) =>
  new RegExp(`@keyframes ${name}\\s*\\{([^{}]*(\\{[^{}]*\\}[^{}]*)*)\\}`).exec(css)?.[1]?.trim();

it("takes every entrance of a page's children away", () => {
  const rules = [...board.matchAll(/([^{}]*\.qpg\s*>[^{}]*)\{([^{}]*)\}/g)];
  const names = rules.flatMap(([, , body]) => {
    const name = /animation(?:-name)?:\s*([\w-]+)/.exec(body ?? "")?.[1];
    return name && name !== "none" ? [name] : [];
  });
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(keyframes(unlayered, name), name).toBe("");
});

it("fades the page itself in", () => {
  expect(unlayered).toMatch(/\.ov \.qpg \{\s*animation: ax-page-in var\(--d-base\) var\(--ease-in-water\) backwards;/);
  expect(keyframes(unlayered, "ax-page-in")).not.toMatch(/transform/);
});
