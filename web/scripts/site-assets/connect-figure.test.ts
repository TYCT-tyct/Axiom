import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cut, readFigure } from "./connect-figure.ts";
import { parsePath } from "./path-data.ts";

const web = join(import.meta.dirname, "../..");
const outputs = cut(readFileSync(join(web, "packages/boards/inputs/Site.logic.html"), "utf8"));

it("keeps the committed figure and kit current with the board (run `pnpm --dir web site-assets`)", () => {
  for (const [name, text] of Object.entries(outputs))
    expect(readFileSync(join(web, "site/src/home", name), "utf8") === text, name).toBe(true);
});

it("leaves no style attribute in the figure, which the page's content security policy would block", () => {
  expect(outputs["connect-figure.svg"]).not.toContain("style=");
});

// The board names the drawing in Chinese only; it is decoration, which the screen's words carry, so it is not read.
it("takes the figure out of what is read", () => {
  const start = outputs["connect-figure.svg"]?.slice(0, 200) ?? "";
  expect(start).toContain('aria-hidden="true"');
  expect(start).not.toMatch(/role="img"|aria-label=/);
});

// The relative rewrite must land every point where the board put it: read both back to absolute tenths and compare.
it("draws every path of the figure through the same points as the board", () => {
  const board = readFigure(readFileSync(join(web, "packages/boards/inputs/Site.logic.html"), "utf8")).clean;
  const ds = (svg: string) => [...svg.matchAll(/ d="([^"]*)"/g)].map((m) => parsePath(m[1] as string));
  const svg = outputs["connect-figure.svg"] as string;
  expect(ds(board).length).toBeGreaterThan(1500);
  expect(ds(svg)).toEqual(ds(board));
  // nothing but the path data changed, and it got shorter
  expect(svg.replace(/ d="[^"]*"/g, "")).toBe(board.replace(/ d="[^"]*"/g, ""));
  // The pinned drawing already uses relative coordinates; keep the shipped figure within its previous 326 kB.
  expect(svg.length).toBeLessThan(326_000);
  expect(svg.length).toBeLessThanOrEqual(board.length);
});

it("says the board's script changed shape when the figure's line is gone", () => {
  expect(() => cut("const K = (() => {\nconst PAGE_CSS = 1;")).toThrow("changed shape");
});
