import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { adminBoard, tabsOf } from "../../scripts/boards/admin-board.ts";
import { JSDOM } from "../../scripts/boards/template.ts";
import type { BoardData } from "../design-admin-data.ts";
import type { Kept } from "./structure-kept.ts";

// A screen's structure: the words that make it the screen it is, with no data in them (docs/frontend.md「截图对比」).
// The board's own page functions run in node (scripts/boards/admin-board.ts); each side is then read in the browser under the
// admin's stylesheet, so what the screen hides (a folded group, a draft bar waiting for a change) is left out of both alike.
// Equal after whitespace normalisation is the only match.
export type Outline = {
  title: string[];
  tabs: string[];
  columns: string[];
  options: string[];
  buttons: string[];
  sections: string[];
  fields: string[];
  switches: string[];
};

const outlineFields = ["title", "tabs", "columns", "options", "buttons", "sections", "fields", "switches"] as const;
type OutlineField = (typeof outlineFields)[number];

// Where each field lives, as selectors the board's markup and the product's share (the product's parts carry roles; the
// board's carry their class). The product is read inside main, the board inside the page function's own output, so
// neither shell is in an outline.
const fieldSelectors: Record<OutlineField, { board: string; page: string }> = {
  title: { board: "h1", page: "h1" },
  tabs: { board: ".adtabs [role=tab]", page: "[role=tab]" },
  columns: { board: "thead th", page: "thead th, [role=columnheader]" },
  options: {
    board: ".adseg button, .adpseg button, select option",
    page: ".adseg button, .adpseg button, [role=radiogroup] label, select option",
  },
  // A link the product draws as a button is the board's button.
  buttons: { board: "button.btn, a.btn", page: "button.btn, a.btn" },
  sections: { board: "h2, h3", page: "h2, h3" },
  fields: { board: "dt, label, .qrl b", page: "dt, label, .qrl b" },
  // A switch is named by its label, which both sides set (the board's adSw, the product's Switch).
  switches: { board: "[role=switch]", page: "[role=switch]" },
};

const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

// An element's own words. A field's name carries its reset button, whose words are that button's label, so a field is
// read without its buttons; a column's sort button is the header itself, so a column is read whole.
function wordsOf(node: Element, field: OutlineField) {
  if (field === "switches") return node.getAttribute("aria-label");
  if (field !== "fields") return node.textContent;
  const copy = node.cloneNode(true) as Element;
  for (const button of copy.querySelectorAll("button")) button.remove();
  return copy.textContent;
}

// Labels in document order, each once: a row's button or a repeated unit is one label.
function outlineOf(root: ParentNode, side: "board" | "page"): Outline {
  const outline = {} as Outline;
  for (const field of outlineFields) {
    const seen = [...root.querySelectorAll(fieldSelectors[field][side])];
    // A choice's own words are its option, not a field.
    const nodes = field === "fields" ? seen.filter((node) => !node.closest("[role=radiogroup]")) : seen;
    // A setting's name carries its reset button; a lone "/" or a unit is no word of the screen.
    const labels = nodes.map((node) => squash(wordsOf(node, field))).filter((label) => /\p{L}/u.test(label));
    // A tab's count badge is data, and so is a number in a label (「发布 2 个」): a tab drops it, any other label reads it
    // as #. A row's button repeats once per row.
    outline[field] = [
      ...new Set(
        field === "tabs"
          ? labels.map((label) => label.replace(/\s*\d[\d,.+]*$/, ""))
          : labels.map((label) => label.replace(/\d[\d,.]*/g, "#")),
      ),
    ];
  }
  return outline;
}

// visibleHtml is an element's markup without what the person cannot see.
function visibleHtml(element: Locator) {
  return element.evaluate((root) => {
    const copy = root.cloneNode(true) as Element;
    const copies = [...copy.querySelectorAll("*")];
    [...root.querySelectorAll("*")].forEach((node, i) => {
      // A closed select's options are not laid out, but they are its choices on screen.
      const shown = node.localName === "option" ? node.closest("select") : node;
      if (!shown?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) copies[i]?.remove();
    });
    return copy.outerHTML;
  });
}

// The page's main area.
// Read once the page holds still: a list that asks for its rows after the first request has settled (and shows no
// loading look meanwhile) would otherwise be read empty. Two reads 300 ms apart must agree; after 5 s the last read
// stands, and whatever it lacks shows as a difference.
export async function pageOutline(page: Page): Promise<Outline> {
  const read = async () =>
    outlineOf(new JSDOM(await visibleHtml(page.locator("main").first())).window.document, "page");
  let last = await read();
  for (let tries = 0; tries < 16; tries++) {
    await page.waitForTimeout(300);
    const next = await read();
    if (JSON.stringify(next) === JSON.stringify(last)) return next;
    last = next;
  }
  return last;
}

// The stylesheet the admin's shell loads, its board's own rules (scripts/boards/admin-sheet.ts).
const boards = join(import.meta.dirname, "../../packages/boards/src");
const sheets = ["AxAdmin/admin.css"].map((file) => readFileSync(join(boards, file), "utf8")).join("\n");

// A board view's content as the screen shows it: its markup, drawn in node, laid out in the browser under those sheets.
export async function boardOutline(page: Page, html: string): Promise<Outline> {
  await page.setContent(`<style>${sheets}</style>${html}`);
  const content = page.locator("main, .adauth").first();
  return outlineOf(new JSDOM(await visibleHtml(content)).window.document, "board");
}

// A board view is named by its route and tab ("pricing:policy"), or by its route alone when the page has no tabs. The
// pages of one record carry its id ("supplier:harbor", then "supplier:harbor:models"), and a sign-in screen is the route the
// board gives it: login, mfa, enrol.
// boardDemo is the board's demo data (its AD), as the board's own page functions draw it.
export function boardDemo(html: string): BoardData {
  return (adminBoard(html).component.ad as unknown as { d: BoardData }).d;
}

// outline is read from the markup alone (for the report of views not compared); html is the whole board, to lay out.
export type BoardView = { view: string; outline: Outline; html: string };

const authScreens = [
  ["login", "登录"],
  ["mfa", "两步验证"],
  ["enrol", "绑定验证器"],
] as const;

// The page itself, without the shell the board draws around it; a sign-in screen has no main.
const contentOf = (root: Element) => root.querySelector("main") ?? root.querySelector(".adauth") ?? root;

// Every view of the board, drawn by its own page functions at the width the admin is compared at.
export function boardOutlines(html: string): BoardView[] {
  const board = adminBoard(html);
  const views: BoardView[] = [];
  const draw = (view: string, route: string, tab?: string, props?: Record<string, string>) => {
    board.show(1440, route, tab, props);
    views.push({ view, outline: outlineOf(contentOf(board.root), "board"), html: board.root.outerHTML });
  };
  for (const route of board.routes) {
    for (const tab of tabsOf(board, route)) draw(tab ? `${route}:${tab}` : route, route, tab);
  }
  // The two pages that take an id (the board's own sample), the record's tabs after the one it opens on.
  const supplier = "supplier:harbor";
  draw(supplier, supplier);
  const tabs = [...board.root.querySelectorAll("main .adtabs [data-tab]")].map(
    (tab) => tab.getAttribute("data-tab") ?? "",
  );
  for (const tab of tabs.slice(1)) draw(`${supplier}:${tab}`, supplier, tab);
  const model = board.component.ad as unknown as { d: { models: { id: string }[] } };
  draw("rmodel", `rmodel:${model.d.models[0]?.id}`);
  for (const [route, page] of authScreens) draw(route, route, undefined, { page });
  return views;
}

const names: Record<OutlineField, string> = {
  title: "标题",
  tabs: "页签",
  columns: "列",
  options: "选项",
  buttons: "按钮",
  sections: "小节标题",
  fields: "字段",
  switches: "开关",
};

const shown = (labels: string[]) => labels.join("｜") || "无";

// What differs in one field. Tabs and column order are read whole; the rest is what is missing and what is extra.
function fieldDifferences(field: OutlineField, want: string[], got: string[]): string[] {
  if (field === "tabs") {
    return want.join("｜") === got.join("｜") ? [] : [`页签不同：看板 ${shown(want)}，页面 ${shown(got)}`];
  }
  const found = [
    ...want.filter((label) => !got.includes(label)).map((label) => `缺少${names[field]}「${label}」`),
    ...got.filter((label) => !want.includes(label)).map((label) => `多出${names[field]}「${label}」`),
  ];
  const sameOrder =
    want.filter((label) => got.includes(label)).join("｜") === got.filter((label) => want.includes(label)).join("｜");
  if (field === "columns" && !sameOrder) found.push(`列顺序不同：看板 ${shown(want)}，页面 ${shown(got)}`);
  return found;
}

// What the page does not match of the board, in words, with the entries of `kept` that excuse some of it taken out. An entry
// that excuses nothing is a difference of its own. `kept` holds the entries of this view only.
export function diffOutlines(board: Outline, page: Outline, kept: Kept[] = []): string[] {
  const found = outlineFields.flatMap((field) => fieldDifferences(field, board[field], page[field]));
  const stale = kept
    .filter((entry) => !found.includes(entry.item))
    .map((entry) => `豁免条目没有对应的差异：${entry.item}`);
  return [...found.filter((item) => !kept.some((entry) => entry.item === item)), ...stale];
}
