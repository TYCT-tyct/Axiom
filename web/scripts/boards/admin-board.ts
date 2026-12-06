import { JSDOM } from "./template.ts";

// The AxAdmin board draws every page with its own script (admin_core.js and the page files the designer builds into
// it): there is no static markup to cut, as there is for the console's and site's boards. So the board is run here, in
// jsdom, the way the canvas runs it: its Component class, mounted on the element its template gives the script, driven
// through its own navigation state. What it draws is what the admin's stylesheet and structure checks are made from.

// The three sizes the designer drew; the board picks its layout from its frame's width (adMode: < 600 phone, < 1100
// tablet).
export const adminWidths = [1440, 820, 390] as const;

type Props = Record<string, string>;
const defaults: Props = {
  theme: "浅色",
  page: "仪表盘",
  view: "正常",
  role: "管理员",
  submission: "正常",
  testResult: "通过",
  auth: "已设置验证器",
};

// What the script reads of the component it extends, as the canvas's runtime gives it.
const runtime = `class DCLogic { constructor(props) { this.props = props; this.state = {}; } setState(s) { Object.assign(this.state, typeof s === "function" ? s(this.state) : s); } }`;

type AdminComponent = {
  ad: { route: string; tab: Record<string, string>; mode: string; signed: boolean; set: boolean };
  adTabDef: Record<string, [string, string][]>;
  adShell(): void;
  adRef(element: Element): void;
  props: Props;
} & Record<string, unknown>;

export type AdminBoard = {
  document: Document;
  routes: string[];
  // show draws one page (and tab) at one width with the given props, as the board's own shell does.
  show(width: number, route: string, tab?: string, props?: Props): void;
  // root is the board's outer element: the scope (.board.ax.ov) every rule of the sheet is written under.
  root: Element;
  component: AdminComponent;
};

export function adminBoard(html: string): AdminBoard {
  const script = html.match(/data-dc-script[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("AxAdmin: the board has no component script");
  const dom = new JSDOM(
    '<div class="board ax ov adboard" lang="zh-CN"><div class="frame fr adframe"><div class="adv"></div></div></div>',
    { runScripts: "outside-only", pretendToBeVisual: true },
  );
  const window = dom.window;
  let width: number = adminWidths[0];
  // jsdom lays nothing out; the frame's width is the one measurement the board's layout choice reads.
  Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", {
    get(this: HTMLElement) {
      return this.classList.contains("fr") ? width : 0;
    },
  });
  Object.assign(window, { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
  window.eval(`${runtime}\n${script}\nwindow.__AdminBoard = Component;`);
  const Component = (window as unknown as { __AdminBoard: new (props: Props) => AdminComponent }).__AdminBoard;
  const component = new Component({ ...defaults });
  component.ppEsc ??= (text: string) =>
    String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
  const host = window.document.querySelector(".adv") as Element;
  component.adRef(host);
  const routes = Object.getOwnPropertyNames(component)
    .filter((key) => key.startsWith("adPg_"))
    .map((key) => key.slice(5).replace(/_/g, "-"))
    // these two take the id of the upstream or model they show: reached from their lists, not as pages of their own
    .filter((route) => route !== "supplier" && route !== "rmodel");
  return {
    document: window.document,
    routes,
    root: window.document.querySelector(".board") as Element,
    component,
    show(next, route, tab, props = {}) {
      width = next;
      component.props = { ...defaults, ...props };
      component.ad.mode = (component.adMode as () => string)();
      component.ad.signed = !props.page || !["登录", "两步验证", "绑定验证器"].includes(props.page);
      component.ad.route = route;
      component.ad.set = route.startsWith("s-");
      if (tab) component.ad.tab[route] = tab;
      component.adShell();
    },
  };
}

// tabsOf lists a page's tabs, or one undefined for a page without them.
export function tabsOf(board: AdminBoard, route: string): (string | undefined)[] {
  const tabs = board.component.adTabDef[route];
  return tabs ? tabs.map(([key]) => key) : [undefined];
}
