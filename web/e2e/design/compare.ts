import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { blankCanvases } from "./canvas.ts";
import { pauseFrames, resumeFrames } from "./frames.ts";
import type { Ruling } from "./rulings.ts";
import { freeze, repaint } from "./stage.ts";

type Rect = { x: number; y: number; width: number; height: number };

// The colour a ruled region is blanked with on both shots: one no board or page uses, so a region is plain to see.
const blank = "#ff00ff";

// No differing pixel is allowed outside the ruled regions, and no share of the page excuses one: a missing 40px icon is
// 0.12% of a 1440x900 shot. Anti-aliasing is left to Playwright's comparator, which skips the pixels it detects as
// anti-aliased and counts a pixel only past its per-pixel colour threshold.
const maxDiffPixels = 0;

export type Comparison = {
  board: string;
  page: string;
  diff?: string;
  // The pixels that differ outside the ruled regions, and their share of the shot; -1 when the sizes differ.
  differentPixels: number;
  differentRatio: number;
  // The share of the viewport the rulings excuse: the union of every ruled box of both sides, all of which are blanked
  // on both shots, and of the ruled canvases.
  excusedShare: number;
  // The share the blanked boxes of the rulings without a wide cover together: what of the page is not compared here.
  blankedShare: number;
  // The rulings over maxRulingShare without a wide, each with its share: what fails the comparison for its size.
  overCap?: string[];
  rulings: string[];
  error?: string;
};

// rects are a region's boxes on one side. A ruling of glyphs covers only the extent of the text in each element, not
// the element's padding, fill or border, which still compare.
async function rects(page: Page, ruling: Ruling, side: "board" | "page"): Promise<Rect[]> {
  const region = ruling[side];
  if (!region || "canvas" in region) return [];
  if (!("selector" in region)) return [region];
  const boxes = await page.locator(region.selector).evaluateAll(
    (elements, text) =>
      elements.map((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const { x, y, width, height } = (text ? range : element).getBoundingClientRect();
        // An SVG shape's box is its geometry: the stroke reaches half its width beyond it. An outer box-shadow (a dot's
        // ring in the page's colour) paints its spread and blur beyond the box. Glyphs are only their text.
        const style = getComputedStyle(element);
        const ring = style.boxShadow.includes("inset")
          ? []
          : [...style.boxShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px (-?[\d.]+)px/g)].map(
              ([, x, y, blur, spread]) =>
                Math.max(Math.abs(Number(x)), Math.abs(Number(y))) + Number(blur) + Number(spread),
            );
        const reach = text
          ? 0
          : element instanceof SVGGraphicsElement
            ? Number.parseFloat(style.strokeWidth) / 2 || 0
            : Math.max(0, ...ring);
        return { x: x - reach, y: y - reach, width: width + 2 * reach, height: height + 2 * reach };
      }),
    ruling.glyphs === true,
  );
  if (!boxes.length) {
    throw new Error(`ruling "${ruling.basis}": ${region.selector} matches nothing on the ${side}`);
  }
  return ruling.edges ? boxes.flatMap(edgesOf) : boxes;
}

// How far in from a box's sides an edges ruling reaches: a 1px line, its anti-aliased neighbour, and the inside of a
// rounded corner, whose arc of radius r comes 0.29r in from both sides at its middle (2.3px for the 8px of a field).
const edgeReach = 3;

// edgesOf is a box's four sides as strips edgeReach wide, so what the box holds is still compared.
function edgesOf({ x, y, width, height }: Rect): Rect[] {
  const reach = Math.min(edgeReach, width / 2, height / 2);
  return [
    { x, y, width, height: reach },
    { x, y: y + height - reach, width, height: reach },
    { x, y, width: reach, height },
    { x: x + width - reach, y, width: reach, height },
  ];
}

// The most of the viewport one ruling may excuse unless it says where its region is compared instead (Ruling.wide). The
// e2e mocks hold other data than the boards' demo, and a ruling that excuses a whole table or section for it hides every
// row height, padding, dot and word inside: a narrow ruling (one column, one value) or the board's data in the mock
// keeps them compared. 12% is about a 1440 board's settings card.
export const maxRulingShare = 0.12;

// The most of the viewport a scene's rulings without a wide may blank together. Under the per-ruling cap, several narrow
// rulings could still blank a whole page between them (a site screen did, 99%); then nothing of it is compared. Canvas
// rulings are not counted: they swap only a bitmap, and what is drawn above it is still compared.
export const maxSceneShare = 0.4;

// covered is the share of a width x height viewport that the union of boxes covers, counted by the centres of 4px cells:
// within a percent of the exact area, enough to hold a cap of whole percents.
export function covered(boxes: Rect[], width: number, height: number) {
  const cell = 4;
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const grid = new Uint8Array(columns * rows);
  // The cells whose centre lies in [start, end), clamped to the viewport.
  const span = (start: number, end: number, count: number) =>
    [start, end].map((at) => Math.min(count, Math.max(0, Math.ceil((at - cell / 2) / cell)))) as [number, number];
  for (const box of boxes) {
    const [left, right] = span(box.x, box.x + box.width, columns);
    const [top, bottom] = span(box.y, box.y + box.height, rows);
    for (let row = top; row < bottom && left < right; row++) grid.fill(1, row * columns + left, row * columns + right);
  }
  return grid.reduce((sum, cellCovered) => sum + cellCovered, 0) / grid.length;
}

// The boxes of a ruling's canvases on one side: they excuse the canvas's own pixels, so they count toward its share.
async function canvasRects(page: Page, ruling: Ruling, side: "board" | "page"): Promise<Rect[]> {
  const region = ruling[side];
  if (!region || !("canvas" in region)) return [];
  return page.locator(region.canvas).evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }),
  );
}

// How far an excused box may sit from the board's: the sides lay out the same text in the same face, so only rounding
// moves a box.
const placeTolerance = 1;

// moved names the boxes of a glyphs ruling that are not where the board's are: a different count, or a box whose
// corner or size is off by more than the tolerance. Only the boxes in the viewport count: the shots hold nothing else.
function moved(ruling: Ruling, sides: readonly [Rect[], Rect[]], width: number, height: number): string | undefined {
  const seen = (box: Rect) => box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0;
  const [board, page] = sides.map((boxes) => boxes.filter(seen)) as [Rect[], Rect[]];
  const off = (a: Rect, b: Rect) =>
    (["x", "y", "width", "height"] as const).some((side) => Math.abs(a[side] - b[side]) > placeTolerance);
  if (board.length === page.length && page.every((box, i) => !off(board[i] as Rect, box))) return undefined;
  return `ruling "${ruling.basis}" excuses glyphs only, but its boxes moved: board ${JSON.stringify(board)}, page ${JSON.stringify(page)}`;
}

// alignColumns gives the board's table of a columns ruling the widths of the page's: the first row's shown cells, one for
// one, in a fixed layout. A table with another count of columns is not the same table, and fails.
async function alignColumns(board: Page, page: Page, ruling: Ruling) {
  const of = (region: Ruling["board"]) => (region && "selector" in region ? region.selector : "");
  // An omitted column's ruling names no region of the page: its table is the page's first.
  const widths = await page
    .locator(of(ruling.page) || "#main table")
    .first()
    .evaluate((cell) =>
      [...(cell.closest("table")?.rows[0]?.cells ?? [])]
        .filter((c) => getComputedStyle(c).display !== "none")
        .map((c) => c.getBoundingClientRect().width),
    );
  const count = await board
    .locator(of(ruling.board))
    .first()
    .evaluate((cell, widths) => {
      const table = cell.closest("table") as HTMLTableElement;
      // A column out of the layout (an omitted one, or one a narrow width hides) has no width to take or give.
      const cells = [...(table.rows[0]?.cells ?? [])].filter((c) => getComputedStyle(c).display !== "none");
      if (cells.length !== widths.length) return cells.length;
      table.style.tableLayout = "fixed";
      cells.forEach((c, i) => {
        c.style.width = `${widths[i]}px`;
        c.style.boxSizing = "border-box";
      });
      return cells.length;
    }, widths);
  if (count !== widths.length) {
    throw new Error(`ruling "${ruling.basis}": the board's table has ${count} columns, the page's ${widths.length}`);
  }
}

// Rectangle rulings cover everything in their boxes; canvas rulings change only the backing pixels under other DOM.
// Restore both after capture so subsequent interaction tests still exercise the original page.
export async function shot(page: Page, blanks: Rect[] = [], canvases: string[] = []) {
  await page.evaluate(
    ({ blanks, colour }) => {
      for (const rect of blanks) {
        const cover = document.createElement("div");
        cover.dataset.designBlank = "";
        // Out to whole pixels: a cover with a fractional edge blends into the pixel it half covers, and that pixel then
        // differs with whatever each side draws under it.
        const left = Math.floor(rect.x);
        const top = Math.floor(rect.y);
        // One CSSOM property at a time: the page's policy refuses style attributes and cssText.
        Object.assign(cover.style, {
          position: "fixed",
          zIndex: "2147483647",
          left: `${left}px`,
          top: `${top}px`,
          width: `${Math.ceil(rect.x + rect.width) - left}px`,
          height: `${Math.ceil(rect.y + rect.height) - top}px`,
          background: colour,
        });
        document.body.append(cover);
      }
    },
    { blanks, colour: blank },
  );
  await pauseFrames(page);
  await freeze(page);
  const saved = await blankCanvases(page, canvases);
  try {
    await repaint(page);
    return await page.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
  } finally {
    await saved.evaluate((restore) => restore());
    await saved.dispose();
    await resumeFrames(page);
    await page.evaluate(() => {
      for (const cover of document.querySelectorAll("[data-design-blank]")) cover.remove();
    });
  }
}

// Keep the differing locations in the job log even when artifact storage is unavailable. Red is Playwright's
// default diff colour; anti-aliased pixels are yellow and excluded from these bounds, as from the assertion.
async function diffLocations(page: Page, diff: string) {
  return page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)], { type: "image/png" }));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let left = canvas.width,
        top = canvas.height,
        right = -1,
        bottom = -1;
      const points: { x: number; y: number; elements: string[] }[] = [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] !== 255 || data[i + 1] !== 0 || data[i + 2] !== 0) continue;
        const x = (i / 4) % canvas.width,
          y = Math.floor(i / 4 / canvas.width);
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        if (points.length === 0) {
          points.push({
            x,
            y,
            elements: document
              .elementsFromPoint(x, y)
              .slice(0, 3)
              .map((el) => `${el.localName}.${[...el.classList].join(".")}`),
          });
        }
      }
      return { left, top, right, bottom, points };
    },
    [...readFileSync(diff)],
  );
}

// compare shoots both sides with the scene's ruled regions blanked, writes board.png and page.png to the scene's
// directory (the board shot is the snapshot Playwright compares with), and compares them with Playwright's own image
// comparison. On a difference it copies Playwright's diff image beside them. It never throws for a difference: the
// caller decides after recording it.
export async function compare(board: Page, page: Page, scene: Ruling[], key: string, info: TestInfo) {
  const blanks: Rect[] = [];
  const excused: Rect[] = [];
  const blanked: Rect[] = [];
  const faults: string[] = [];
  const overCap: string[] = [];
  const { width, height } = page.viewportSize() as { width: number; height: number };
  const canvases = (side: "board" | "page") =>
    scene.flatMap((ruling) => {
      const region = ruling[side];
      return region && "canvas" in region ? [region.canvas] : [];
    });
  // Both sides unblanked, beside the comparison's shots, for people to look at side by side (the gallery). A shot pauses
  // frames and freezes motion, so the rulings are measured first; the shots are taken in `finally`, so a ruling that no
  // longer matches still fails the scene but never costs its pictures.
  const shots = dirname(info.snapshotPath(key, "board.png"));
  mkdirSync(shots, { recursive: true });
  try {
    await measure();
  } finally {
    writeFileSync(join(shots, "board-raw.png"), await shot(board, [], canvases("board")));
    writeFileSync(join(shots, "page-raw.png"), await shot(page, [], canvases("page")));
  }
  async function measure() {
    for (const ruling of scene.filter((ruling) => ruling.columns)) await alignColumns(board, page, ruling);
    for (const ruling of scene) {
      const sides = [await rects(board, ruling, "board"), await rects(page, ruling, "page")] as const;
      blanks.push(...sides[0], ...sides[1]);
      const boxes = [...sides[0], ...sides[1], ...(await canvasRects(board, ruling, "board"))];
      boxes.push(...(await canvasRects(page, ruling, "page")));
      excused.push(...boxes);
      if (!ruling.wide) blanked.push(...sides[0], ...sides[1]);
      const share = covered(boxes, width, height);
      if (share > maxRulingShare && !ruling.wide) {
        overCap.push(`${(share * 100).toFixed(1)}% ${ruling.basis}`);
        faults.push(
          `ruling "${ruling.basis}" excuses ${(share * 100).toFixed(1)}% of the viewport, over the ${maxRulingShare * 100}% one ruling may: narrow it, give the mock the board's data, or say where the region is compared instead (wide)`,
        );
      }
      const away = ruling.glyphs && moved(ruling, sides, width, height);
      if (away) faults.push(away);
    }
  }
  const reference = await shot(board, blanks, canvases("board"));
  const actual = await shot(page, blanks, canvases("page"));
  const result = await compareShots(reference, actual, key, info, scene, page);
  result.excusedShare = covered(excused, width, height);
  result.blankedShare = covered(blanked, width, height);
  if (result.blankedShare > maxSceneShare) {
    faults.push(
      `the rulings blank ${(result.blankedShare * 100).toFixed(1)}% of the viewport together, over the ${maxSceneShare * 100}% a scene may: give the mock the board's data or fix the page, so less is left uncompared`,
    );
  }
  if (overCap.length) result.overCap = overCap;
  if (faults.length) result.error = [result.error, ...faults].filter(Boolean).join("\n");
  return result;
}

export async function comparePart(board: Locator, page: Locator, key: string, info: TestInfo) {
  await Promise.all([freeze(board.page()), freeze(page.page())]);
  const options = { animations: "disabled", caret: "hide", scale: "css" } as const;
  const [reference, actual] = await Promise.all([board.screenshot(options), page.screenshot(options)]);
  return compareShots(reference, actual, key, info, []);
}

async function compareShots(
  expected: Buffer,
  actual: Buffer,
  key: string,
  info: TestInfo,
  scene: Ruling[],
  page?: Page,
) {
  const reference = info.snapshotPath(key, "board.png");
  const result: Comparison = {
    board: reference,
    page: join(dirname(reference), "page.png"),
    differentPixels: 0,
    differentRatio: 0,
    excusedShare: 0,
    blankedShare: 0,
    rulings: scene.map((ruling) => ruling.basis),
  };
  mkdirSync(dirname(reference), { recursive: true });
  writeFileSync(reference, expected);
  writeFileSync(result.page, actual);
  try {
    expect(actual).toMatchSnapshot([key, "board.png"], { maxDiffPixels });
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    // Playwright says "N pixels (ratio 0.12 of all image pixels) are different", or that the sizes differ. The ratio it
    // prints is rounded to hundredths; the shot's size from its PNG header (width and height at bytes 16 and 20) gives
    // the exact one.
    const pixels = Number(result.error.match(/(\d+) pixels \(ratio/)?.[1] ?? -1);
    result.differentPixels = pixels;
    result.differentRatio = pixels < 0 ? -1 : pixels / (actual.readUInt32BE(16) * actual.readUInt32BE(20));
    const diff = info.attachments.findLast((attachment) => attachment.name.endsWith("diff.png"))?.path;
    if (diff) {
      result.diff = join(dirname(reference), "diff.png");
      writeFileSync(result.diff, readFileSync(diff));
      if (page) console.info(`${key}: diff locations ${JSON.stringify(await diffLocations(page, diff))}`);
    }
  }
  return result;
}
