import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { JSDOM } from "jsdom";
import { readBoard } from "../../packages/boards/source.ts";
import type { Kept } from "./structure-kept.ts";

// A screen's structure: the words that make it the screen it is, with no data in them (docs/frontend.md「截图对比」).
// The board's own page functions run in node, so no browser renders a board; the product side reads the same fields from
// the page in the browser. Equal after whitespace normalisation is the only match.
export type Outline = {
  title: string[];
  tabs: string[];
  columns: string[];
  options: string[];
  buttons: string[];
  sections: string[];
  fields: string[];
};

const outlineFields = ["title", "tabs", "columns", "options", "buttons", "sections", "fields"] as const;
type OutlineField = (typeof outlineFields)[number];

// Where each field lives, as selectors the board's markup and the product's share (the product's parts carry roles; the
// board's carry their class). The product is read inside main, the board inside the page function's own output, so
// neither shell is in an outline.
const fieldSelectors: Record<OutlineField, { board: string; page: string }> = {
  title: { board: "h1", page: "h1" },
  tabs: { board: ".adtabs [role=tab]", page: "[role=tab]" },
  columns: { board: "thead th", page: "thead th, [role=columnheader]" },
  options: { board: ".adseg button, select option", page: "[role=radiogroup] label, select option" },
  buttons: { board: "button.btn", page: "button.btn" },
  sections: { board: "h2, h3", page: "h2, h3" },
  fields: { board: "dt, label, .qrl b", page: "dt, label, .qrl b" },
};

const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

// An element's own words: what a button inside it says is that button's label.
function wordsOf(node: Element) {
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
    const labels = nodes.map((node) => squash(wordsOf(node))).filter((label) => /\p{L}/u.test(label));
    // A tab's count badge is data; a row's button repeats once per row.
    outline[field] = [
      ...new Set(field === "tabs" ? labels.map((label) => label.replace(/\s*\d[\d,.+]*$/, "")) : labels),
    ];
  }
  return outline;
}

// The page's main area, read as the board's page function's output is: from its markup, so one extraction serves both.
export async function pageOutline(page: Page): Promise<Outline> {
  const html = await page
    .locator("main")
    .first()
    .evaluate((main) => main.outerHTML);
  return outlineOf(new JSDOM(html).window.document, "page");
}

export type BoardView = { route: string; tab?: string; outline: Outline };

// The routes that take an id, which the board's page function needs as part of the route.
const needsId = new Set(["supplier", "rmodel"]);

// Playwright starts a new worker after each failed test, and each would run the board's 55 views again (seconds on a busy
// machine). The result depends on the board and on this file alone, so it is kept in a file named by their hash.
export function boardOutlines(file: string): BoardView[] {
  const html = readBoard(file);
  const key = createHash("sha1")
    .update(html)
    .update(readFileSync(import.meta.filename))
    .digest("hex")
    .slice(0, 16);
  const cache = join(tmpdir(), `axiom-board-outlines-${key}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const views = runBoard(html, file);
  writeFileSync(cache, JSON.stringify(views));
  return views;
}

function runBoard(html: string, file: string): BoardView[] {
  const script = html.match(/data-dc-script[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error(`${file} is not a board: no data-dc-script`);
  const frame = new JSDOM(`<div class="fr"><div class="adv"></div></div>`).window;
  const media = () => ({ matches: false, addEventListener() {} });
  class DCLogic {
    props: unknown;
    state: Record<string, unknown> = {};
    constructor(props: unknown) {
      this.props = props;
    }
    setState(state: object) {
      Object.assign(this.state, state);
    }
  }
  const Component = new Function("DCLogic", "window", "document", "matchMedia", `${script}\nreturn Component;`)(
    DCLogic,
    frame,
    frame.document,
    media,
  );
  const props = { theme: "浅色", page: "仪表盘", view: "正常", role: "管理员", submission: "正常", testResult: "通过" };
  const board = new Component({ ...props, auth: "已设置验证器" });
  board.ppEsc ??= (s: string) => s.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  board.adRef(frame.document.querySelector(".adv"));
  const routes = Object.getOwnPropertyNames(board)
    .filter((key) => key.startsWith("adPg_"))
    .map((key) => key.slice(5).replaceAll("_", "-"))
    .filter((route) => !needsId.has(route));
  const views: BoardView[] = [];
  for (const route of routes) {
    board.ad.route = route;
    for (const [tab] of board.adTabDef[route] ?? [[undefined]]) {
      if (tab) board.ad.tab[route] = tab;
      const page = board.adPage();
      const html = `<main>${board.adHead(page)}${page.tabs ? board.adTabs(page) : ""}${page.body}</main>`;
      views.push({ route, tab, outline: outlineOf(new JSDOM(html).window.document, "board") });
    }
  }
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
