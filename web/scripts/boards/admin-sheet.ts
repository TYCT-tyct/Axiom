import { mapBlocks, splitTop } from "../css-text.ts";
import { type AdminBoard, adminWidths, tabsOf } from "./admin-board.ts";
import { collectMatched, sharedRegionCSS, uniqueSelectors } from "./region-css.ts";

// The board marks its root (.app2.adapp) with its layout as a class its script sets from the frame's width: ad-p under
// 600px, ad-t under 1100px, ad-d above, and phn on the phone (adMode, adShell). The product sizes its shell with CSS, so
// each such rule becomes the same rule under a container query on the shell (.ov, as the console's are), and the page
// needs no script to pick a layout.
const widths = {
  p: "(max-width: 599.98px)",
  t: "(min-width: 600px) and (max-width: 1099.98px)",
  d: "(min-width: 1100px)",
} as const;
type Width = keyof typeof widths;
const marks = /:not\(\.ad-([dtp])\)|\.ad-([dtp])(?![\w-])|\.phn(?![\w-])/g;

// unmarked is the selector without its width mark and the container condition the mark stood for. A mark always sits on
// the root's compound (.app2.phn, .adapp.ad-p); a bare one stands for that root.
function unmarked(selector: string): { selector: string; condition?: string } {
  let condition: string | undefined;
  const bare = selector.replace(marks, (_, not: Width | undefined, is: Width | undefined, at: number, text: string) => {
    const width = not ?? is ?? "p";
    const next = not ? `not (${widths[width]})` : widths[width];
    if (condition && condition !== next) throw new Error(`AxAdmin: ${selector} has two width marks`);
    condition = next;
    const alone = at === 0 || /[\s>+~(]/.test(text[at - 1] ?? "");
    return alone ? ".app2" : "";
  });
  return { selector: bare, condition };
}

// widthQueries rewrites every rule that carries a width mark: its marked selectors move under `@container ov
// <condition>`, one rule per condition, right after what is left of the rule, so the cascade order is kept.
export function widthQueries(css: string): string {
  return mapBlocks(css, (prelude, body) => {
    const head = prelude.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    if (head.startsWith("@keyframes") || head.startsWith("@font-face")) return `${prelude}{${body}}`;
    if (head.startsWith("@")) return `${prelude}{${widthQueries(body)}}`;
    const plain: string[] = [];
    const queried = new Map<string, string[]>();
    for (const one of splitTop(head, /,/)) {
      const { selector, condition } = unmarked(one);
      if (condition) queried.set(condition, [...(queried.get(condition) ?? []), selector]);
      else plain.push(selector);
    }
    if (!queried.size) return `${prelude}{${body}}`;
    const rules = [...queried].map(([condition, list]) => `@container ov ${condition}{${list.join(",")}{${body}}}`);
    return `${plain.length ? `${plain.join(",")}{${body}}` : ""}${rules.join("")}`;
  });
}

// What the board draws: every page and tab at each of its three widths; every page's loading, empty and failing states
// and the one a role without the permission sees; the sign-in screens; and, at the desktop width, each page's first row
// opened (its drawer) and each action pressed once, on the first page that has it (dialogs, menus, notices: an action
// draws the same thing from any page). seen runs after each view is drawn, before the next replaces it.
function eachView(board: AdminBoard, seen: () => void) {
  const pressed = new Set<string | undefined>();
  for (const width of adminWidths)
    for (const route of board.routes)
      for (const tab of tabsOf(board, route)) {
        board.show(width, route, tab);
        seen();
        if (width === adminWidths[0]) pressEach(board, () => board.show(width, route, tab), pressed, seen);
      }
  // More is a phone-only action, so the desktop action pass never opens its grid.
  board.show(390, "audit");
  board.root.querySelector<HTMLElement>('[data-act="more"]')?.click();
  seen();
  eachState(board, seen);
}

// eachState draws each page's loading, empty, failing and forbidden states, and the sign-in screens at each width.
function eachState(board: AdminBoard, seen: () => void) {
  const states: Record<string, string>[] = [{ view: "加载中" }, { view: "空" }, { view: "出错" }, { role: "没有权限" }];
  for (const route of board.routes)
    for (const props of states) {
      board.show(adminWidths[0], route, undefined, props);
      seen();
    }
  for (const page of ["登录", "两步验证", "绑定验证器"])
    for (const width of adminWidths) {
      board.show(width, board.routes[0] as string, undefined, { page });
      seen();
    }
}

// pressEach opens the page's first row, then presses each action the page offers that no earlier page did, redrawing
// the page (again) before each press.
function pressEach(board: AdminBoard, again: () => void, pressed: Set<string | undefined>, seen: () => void) {
  const press = (selector: string) => {
    again();
    board.root.querySelector<HTMLElement>(selector)?.click();
    seen();
  };
  press("tr[data-row], tr[data-go]");
  const actions = new Set([...board.root.querySelectorAll<HTMLElement>("[data-act]")].map((e) => e.dataset.act));
  for (const action of actions) {
    if (pressed.has(action)) continue;
    pressed.add(action);
    press(`[data-act="${action}"]`);
  }
}

// The classes the board's script turns on and off as the person works (on, open, err): their rules are kept although
// no copied view caught the element in that state.
function toggled(logic: string): string[] {
  return [...new Set([...logic.matchAll(/classList\.(?:add|toggle|remove)\('([\w-]+)'/g)].map((m) => m[1] as string))];
}

// adminSheet is the board's stylesheet cut to what the board draws: the rules any drawn view matches, in the board's
// order and @layer board, scoped to the shell's root as the console's sheet is (sharedRegionCSS).
// shared is markup of the board parts @axiom/ui draws itself (toasts, dialogs, menus: the uiPrimitivesMarkup the console's
// sheet keeps too), so the admin, which loads only this sheet, keeps their rules whatever the board's views show.
export function adminSheet(css: string, logic: string, board: AdminBoard, shared: Element): string {
  const sheet = widthQueries(css);
  const candidates = uniqueSelectors(sheet);
  const states = toggled(logic);
  const kept = new Set<string>();
  // Matched view by view: a selector kept once is not tried again, and no view is held after it is replaced.
  const match = (root: Element) =>
    collectMatched(candidates, kept, new Set([root, ...root.querySelectorAll("*")]), undefined, states);
  match(shared);
  eachView(board, () => match(board.root));
  return sharedRegionCSS(sheet, kept);
}
