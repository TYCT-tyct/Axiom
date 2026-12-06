import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { compare, maxSceneShare } from "./design/compare.ts";
import { type Ruling, rulings } from "./design/rulings.ts";
import { stage } from "./design/stage.ts";

// What a ruling of glyphs excuses in the screenshot comparison (design/compare.ts), on pages of its own so it runs
// without the design boards (design.spec.ts needs them): the text's own extent, and nothing of the control around it.

const view = {
  viewport: { width: 240, height: 80 },
  colorScheme: "light" as const,
  timezoneId: "Asia/Shanghai",
  time: new Date("2026-10-24T04:00:00Z"),
};

// A link drawn as a control: padding, a fill and a border around its text.
async function link(page: Page, text: string, style = "") {
  await stage(page, view);
  await page.goto("about:blank");
  await page.setViewportSize(view.viewport);
  await page.setContent(`<!doctype html><body style="margin:0;background:#fff">
    <a style="display:inline-block;width:96px;margin:16px;padding:8px 24px;font:16px monospace;background:#e8e8ec;border:1px solid #60646c;${style}">${text}</a>`);
}

const glyphs: Ruling[] = [
  { scene: "", basis: "test", board: { selector: "a" }, page: { selector: "a" }, glyphs: true },
];

test.describe("a ruling of glyphs", () => {
  for (const { name, text, style, fails, boardStyle = "" } of [
    { name: "excuses other glyphs in the same box", text: "EM", style: "", fails: false },
    { name: "fails a control whose fill changed", text: "EN", style: "background:#b00000", fails: true },
    { name: "fails a control whose border changed", text: "EN", style: "border-color:#b00000", fails: true },
    { name: "fails a box that moved", text: "EN", style: "margin-left:36px", fails: true },
    { name: "fails text that moved inside a control that did not", text: "EN", style: "text-indent:12px", fails: true },
    // the shots hold only the viewport: a box below it on both sides is neither shot nor placed
    {
      name: "passes boxes outside the view, wherever they are",
      text: "EN",
      style: "margin-top:160px",
      boardStyle: "margin-top:120px",
      fails: false,
    },
  ]) {
    test(name, async ({ context }, info) => {
      const board = await context.newPage();
      const page = await context.newPage();
      await link(board, "EN", boardStyle);
      await link(page, text, style);
      const result = await compare(board, page, glyphs, `glyphs-${info.title.replace(/\W+/g, "-")}`, info);
      if (fails) expect(result.error).toBeDefined();
      else expect(result.error).toBeUndefined();
      await board.close();
      await page.close();
    });
  }
});

// Rulings that each stay under the per-ruling cap can still blank most of a page between them; the scene then fails.
test("fails a scene whose rulings blank too much together", async ({ context }, info) => {
  const bands = [0, 1, 2, 3, 4].map(
    (i) => `<div id="b${i}" style="height:${80 * 0.1}px;background:#${i}${i}${i}"></div>`,
  );
  const open = async () => {
    const page = await context.newPage();
    await link(page, "EN");
    await page.evaluate((html) => document.body.insertAdjacentHTML("afterbegin", html), bands.join(""));
    return page;
  };
  const scene: Ruling[] = [0, 1, 2, 3, 4].map((i) => ({
    scene: "",
    basis: `band ${i}`,
    ...{ board: { selector: `#b${i}` }, page: { selector: `#b${i}` } },
  }));
  const result = await compare(await open(), await open(), scene, "scene-share", info);
  expect(result.blankedShare).toBeGreaterThan(maxSceneShare);
  expect(result.error).toContain("together");
});

// A wide ruling names the spec that compares its region instead; one that names no spec of this directory says nothing.
test("names an existing spec in every wide ruling", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const missing = rulings.filter((ruling) => ruling.wide && !existsSync(join(here, ruling.wide.split(":")[0] ?? "")));
  expect(missing.map((ruling) => `${ruling.scene}: ${ruling.wide}`)).toEqual([]);
});
