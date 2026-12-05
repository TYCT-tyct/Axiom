import type { Region } from "../regions.ts";

// The console's pages that the shell links to, by the board's page key. The shell's departures from the drawing are
// holes the page fills: a region rendered with the drawing's own values is the drawing (boards.spec), and the console
// supplies the document scroll, its fonts, and leaves out what is not built (#816), as values.
const account = ["profile", "security", "notify"];
const pages = [
  "ov",
  "usage",
  "logs",
  "keys",
  "route",
  "presets",
  "plugins",
  "byok",
  "observe",
  "bill",
  "mkeys",
  ...account,
];
const unbuiltPages = ["budget", "prefs"];
const link = (selector: string, pg: string) => ({
  [selector]: { tag: "link", set: { href: `{{to_${pg}}}`, hidden: `{{hide_${pg}}}` } },
});
const links = (scope: string, keys: string[]) =>
  Object.assign({}, ...keys.map((pg) => link(`${scope}[data-pg=${pg}]`, pg)));
// A menu entry the board draws as a clickable <div> takes focus and the keys a button does, and keeps its look.
const button = { role: "button", tabindex: "0", onkeydown: "{{press}}" };
const expanded = (hole: string) => ({ "aria-expanded": `{{${hole}}}` });
const unbuilt = { unless: "unbuilt" };
const placeholder = { set: { style: "{{placeholder}}" } };
const styled = (hole: string, more: Record<string, string> = {}) => ({ set: { style: `{{${hole}}}`, ...more } });
const shellEnglish = {
  m5ce662ac8d: "Account settings",
  md041c02e58: "Search pages and keys, or type a command",
  m44ce7ae909: "Search",
  mdc569f3d8d: "Balance",
  m2c363db2ea: "Top up",
  ma57cfcb842: "Help",
  m83db2e5d84: "Models and pricing",
  mb94d13a45e: "Profile",
  mdfe0487d70: "Sign-in and security",
  m4b6ded8a7f: "Notifications",
  m86a63f23a0: "Appearance",
  m217cfe7db1: "System",
  maa0819dfc4: "Light",
  ma6b75d0680: "Dark",
  m3ab8cc1593: "Sign out",
  mfea405f9b0: "Overview",
  m7dbac1c20f: "Logs",
  m38844b135c: "More",
  mf1de1e2621: "Presets",
  m58aeb636ad: "Bring your own key",
  mc15323851b: "Billing",
  m572cf45ba4: "Back",
  m1bf1ab1035: "Collapse or expand the sidebar",
  m81e531c3b1: "Appearance and language",
  // What the drawing shows that the console hides or has not built (#816), translated so the region stays complete.
  md1f3e891d3: "At the 7-day daily average of ¥8.88, it runs out on ",
  m3bb8a15d6e: "November 17",
  m9e576b565a: ".",
  md5f5a7a010: "Today",
  m47912ebb84: "Nov",
  m57844391cf: "Dec",
  m0370bac54b: "Automatic top-up",
  m1a03b814c2: "Top up ¥200 when the balance falls below ¥50",
  me0b97e179f: "Report a problem",
  mc044f887b3: "Contact us",
  m2687ccdbb1: "Docs",
  me8a4f7c09d: "Service status",
  m42723e8b49: "Usage",
  mb9670c85a4: "Routing",
  me806fbbe8e: "Plugins",
  mbf13911816: "Guardrails and budgets",
  mba1902c7c9: "Observability",
  m650eb042f0: "Management keys",
  m15dec50795: "Personal",
  m1eaba8087e: "Production",
  m7ea2dbe244: "Evaluation",
};

// The shown frame: the bar, the page's area and, on the wide board, the sidebar, each with a style the page supplies.
const frame = (app: string) => ({
  ".app2": styled("appStyle", { "data-shell": app }),
  ".gbar": styled("barStyle"),
  "main.scr": styled("mainStyle", { id: "main", tabindex: "-1" }),
  ".qpages": styled("pagesStyle"),
  [unbuiltPages.map((pg) => `:is(.qnav, .otabs a, .qmi)[data-pg=${pg}]`).join(", ")]: unbuilt,
});

// The bar's menus, the same on both boards.
// The mark leads to the website, as the topbar board's does: the bar changes in place between the two.
const menus = {
  ".glogo": { set: { href: "{{to_site}}", "aria-label": "{{home}}" } },
  ".ghlp": { set: expanded("helpOpen") },
  // The help entries the site configures (status, contact) are links, left out while it sets none; reporting a
  // problem is not built (#816): drawn, named 待定 by the page, and not pressable. The models and the docs left the help
  // menu for the bar's 模型 ▾, 排行榜 ▾ and 文档 (topbar design 「控制台顶栏」).
  ".qhlp > [onclick*=rpOpen]": { set: { "aria-disabled": "{{reportUnbuilt}}" } },
  ".qhlp > [onclick*=fnContact]": { tag: "link", set: { href: "{{to_contact}}", hidden: "{{hide_contact}}" } },
  ".qhlp > [onclick*=soonS]": { tag: "link", set: { href: "{{to_status}}", hidden: "{{hide_status}}" } },
  ".qhlp > .pmd:nth-of-type(1)": { unless: "hide_status" },
  ".qgav": { set: expanded("meOpen") },
};

const wide = {
  ...frame("app"),
  ".pm": { set: { "data-shell": "popover" } },
  ".qbc": { set: { "aria-label": "{{path}}" } },
  ".qnv": { set: { "aria-label": "{{navigation}}" } },
  // The balance popover's automatic top-up is not built; its runway and timeline need a spend history.
  ".bp .pmd, .bp .bpr": unbuilt,
  ".bp .bpt, .bp .rwb, .bp .rwl": { unless: "noRunway" },
  // The space switch lists the personal space; the team spaces are drawn and named 待定 (O1).
  ".gbar .qbc > .pw:first-child .qbcb": { set: { ...expanded("spsOpen"), "aria-haspopup": "menu" } },
  ".qspm .tmon, .qspm .mut2": { set: { "aria-disabled": "true" } },
  ".qspm .qspi:not(.tmon)": { set: { "aria-current": "true" } },
  ".gsr .mono": styled("monoStyle"),
  ".abody": styled("bodyStyle", { "data-shell": "body" }),
  ".sbar": styled("sidebarStyle"),
  ".mainw2": styled("panelStyle", { "data-shell": "panel" }),
  ".g11r > .pw:first-child": { set: { hidden: "{{hide_bill}}" } },
  ".gbal": { set: expanded("balanceOpen") },
  ".scol": { set: expanded("sidebarOpen") },
  ...links(".qnav", pages),
};

const phone = {
  ...frame("phone"),
  ".pm": styled("sheetStyle", { "data-shell": "popover" }),
  // The space switch is not built here; the bar keeps its place, as it lays out the buttons after it.
  ".gbar > .qbcp": placeholder,
  ".otabs": styled("tabsStyle", { "aria-label": "{{navigation}}", "data-shell": "tabs" }),
  ".otabs > a:not([data-pg])": { set: { ...button, ...expanded("moreOpen") } },
  ...links(".otabs > a", ["ov", "usage", "logs", "keys"]),
  ...links(".qmi", ["route", "presets", "byok", "bill"]),
};

// The board styles its tabs only where it lays the page out for a phone (up to 600px), but the console and admin take
// the phone's shell below 820px, where the page keeps the tablet layout; the tabs keep the phone's look at those widths
// too. These are the board's rules for them as drawn; only the phone's shell has the tabs.
const phoneTabs: NonNullable<Region["css"]> = {
  ".ov .otabs":
    "position:absolute;left:0;right:0;bottom:0;z-index:9;display:grid;grid-template-columns:repeat(5,1fr);height:84px;padding:8px 8px 30px;background:var(--glass);backdrop-filter:blur(18px) saturate(1.4);box-shadow:inset 0 var(--bw) 0 var(--line)",
  ".ov .otabs a": "display:flex;flex-direction:column;align-items:center;gap:3px;font-size:12px;color:var(--t2)",
  ".ov .otabs a.on": "color:var(--t1)",
  ".ov .otabs a.on .ic .f": "opacity:1",
  ".ov .otabs a.on .ic .o": "opacity:0",
};

// What is drawn but not built reads as such: dimmed, and not answering the pointer.
const disabled: NonNullable<Region["css"]> = {
  ".ov .pmi[aria-disabled=true], .ov .pmi[aria-disabled=true]:hover": "opacity:.55;cursor:default;background:none",
};

// The inbox's bell, which the page adds to the bar: the count on the button and the width of its dropdown.
const bell: NonNullable<Region["css"]> = {
  ".ov .qbell": "position:relative",
  ".ov .qbell .qbdg":
    "position:absolute;top:2px;right:2px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:var(--warn);color:#fff;font-size:11px;font-weight:600;line-height:16px;text-align:center;font-variant-numeric:tabular-nums;box-shadow:0 0 0 2px var(--page)",
  ".ov .qinbox": "width:min(360px,calc(100vw - 24px));max-height:min(480px,70dvh);overflow:auto",
};

// Going between the website and the console, the avatar stays where it is and the sidebar slides in or out
// (css/base.css); the website's bar gives its avatar the same name (site/src/home/topbar.module.css).
const stays: NonNullable<Region["css"]> = { ".ov .qgav": "view-transition-name:ax-avatar" };

// Besides the drawing's own omissions, what it hides in the personal space it shows: the team and workspace levels and
// the space switch's menus (O1, #816), and the help menu's models and docs, which moved to the bar (menus above). Left
// out, they cost the console nothing; the drawing is unchanged.
const omitted = [
  ".qhlp > .pmi:has(.ic-docs)",
  ".qhlp > .pmi:has(.ic-models)",
  ".qhlp > .pmd:nth-of-type(2)",
  ".qdrs",
  ".qdr",
  ".kov",
  ".tst",
  ".pnS",
  ".pnW",
  ".gbar .qbc > .onW",
  ".gbal .sxT",
  ".bp > .sxT",
  ".qswp",
  ".qmore > .onW",
  ".qmore > .onS2",
  ".otabs.onS2",
];

const shell = (board: string): Region => ({
  board,
  name: "Shell",
  roots: [".board"],
  omit: omitted,
  children: ".qpages",
  // The inbox's bell, which the drawing leaves out: the page puts it in the bar, before the help entry; on the wide board
  // the website's 模型 ▾, 排行榜 ▾ and 文档 come before the balance (the topbar board's .tbql).
  before: { bell: ".pw:has(> .ghlp)", ...(board === "AxApp" ? { quick: ".g11r > .pw:first-child" } : {}) },
  // The site's logo, or its initial where the board draws an A; the account menu, which the topbar board redrew and
  // the website shares (AccountMenu in @axiom/ui); on a phone, the website's 模型 ▾, 排行榜 ▾ and 文档 at the end of 更多.
  slots: { mark: ".glogo .bm", menu: ".qme", ...(board === "AxApp" ? {} : { siteNav: ".qmore .cfnx" }) },
  english: shellEnglish,
  text: {
    ...(board === "AxApp"
      ? {
          balance: ".gbal .sxP",
          balanceCurrency: ".bp > .sxP .bpv .cy",
          balanceWhole: ".bp > .sxP .bpv",
          balanceFraction: ".bp > .sxP .bpv .ct",
          keyHint: ".gsr .mono",
          spUser: ".qspm .qspi:not(.tmon) .pmt > span",
          spBalance: ".qspm .qspi:not(.tmon) .qspb",
          teamName: ".qspm .tmon .pmt > b",
          teamNote: ".qspm .tmon .pmt > span",
          teamBalance: ".qspm .tmon .qspb",
          newTeam: ".qspm .mut2 > span",
        }
      : {}),
  },
  // The drawing's own frame size and language; the board's style keeps its {{vars}}, after which the page's declarations
  // win.
  attributes: {
    lang: { selector: ".board", attribute: "lang" },
    frameStyle: { selector: ".frame", attribute: "style" },
    // The balance popover's runway bar and its two marks: the drawing's own values until the page computes its own.
    ...(board === "AxApp"
      ? {
          runFill: { selector: ".bp > .sxP .rwb > i", attribute: "style" },
          runMark: { selector: ".bp > .sxP .rwb > em", attribute: "style" },
        }
      : {}),
  },
  elements: { ...menus, ...(board === "AxApp" ? wide : phone) },
  css: {
    ...disabled,
    ...bell,
    ...stays,
    // on a phone the account menu is a sheet across the window, as the topbar board's is
    ...(board === "AxApp"
      ? {
          ".ov .sbar": "view-transition-name:ax-side",
          // The drawing's side columns share what the search leaves and may be narrower than what they hold, which then
          // spills over the search: the website's menus put into the bar (quick) and a long balance, wider in English,
          // need more than half. Each side keeps at least its own width and the search takes what is left, up to the
          // drawing's 400px, down to its icon and key hint; this replaces the drawing's narrower columns under 1101px.
          ".ov .gbar.g11": "grid-template-columns:minmax(max-content,1fr) minmax(0,400px) minmax(max-content,1fr)",
        }
      : { ...phoneTabs, ".ov .phn .qme": "width:auto" }),
  },
});

/** @public loaded by regions.ts from the directory listing */
export default ["AxApp", "AxAppPhone"].map(shell);
