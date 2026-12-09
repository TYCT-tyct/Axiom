import { beforeEach, describe, expect, it, vi } from "vitest";
import { type MenuEvent, type MenuState, menuStep } from "./account-menu-state";
import { schemeOf, toggledTheme } from "./preferences";
import { planTurn } from "./rewrite";
import { newLook, waterLevel } from "./tide";

const chosen: string[] = [];
vi.mock("./i18n", async (actual) => ({
  ...(await actual<typeof import("./i18n")>()),
  chooseLanguage: async (language: string) => {
    chosen.push(language);
  },
  // both languages' words are in the page, as on the website
  loadLanguage: async () => undefined,
}));
vi.mock("./rewrite", async (actual) => ({
  ...(await actual<typeof import("./rewrite")>()),
  rewrite: (change: () => void) => change(),
}));
const { languageChoices, lastLanguageChange, switchLanguage, undoLanguage, undoMs } = await import("./language");

describe("the account menu", () => {
  const run = (events: MenuEvent[], from: MenuState = null) => events.reduce(menuStep, from);

  it.each([
    { name: "opens on its main list", events: [{ type: "open" }], want: { view: "main", query: "", at: 0 } },
    {
      name: "turns into the language list in place",
      events: [{ type: "open" }, { type: "languages" }],
      want: { view: "languages", query: "", at: 0 },
    },
    {
      name: "a search starts the highlight at the top",
      events: [
        { type: "open" },
        { type: "languages" },
        { type: "move", by: 1, count: 2 },
        { type: "query", query: "en" },
      ],
      want: { view: "languages", query: "en", at: 0 },
    },
    {
      name: "the highlight stays within the rows",
      events: [{ type: "open" }, { type: "languages" }, { type: "move", by: 5, count: 2 }],
      want: { view: "languages", query: "", at: 1 },
    },
    {
      name: "back returns to the main list and forgets the search",
      events: [{ type: "open" }, { type: "languages" }, { type: "query", query: "x" }, { type: "back" }],
      want: { view: "main", query: "", at: 0 },
    },
    {
      name: "escape in the list steps back, not out",
      events: [{ type: "open" }, { type: "languages" }, { type: "escape" }],
      want: { view: "main", query: "", at: 0 },
    },
    { name: "escape on the main list closes it", events: [{ type: "open" }, { type: "escape" }], want: null },
    {
      name: "picking a language closes it",
      events: [{ type: "open" }, { type: "languages" }, { type: "picked" }],
      want: null,
    },
    { name: "a closed menu stays closed", events: [{ type: "languages" }, { type: "back" }], want: null },
  ] as { name: string; events: MenuEvent[]; want: MenuState }[])("$name", ({ events, want }) => {
    expect(run(events)).toEqual(want);
  });
});

describe("the language list", () => {
  const named = (language: string) => ({ zh: "简体中文", en: "英语" })[language] ?? language;
  it.each([
    { query: "", browser: "en", recent: [], want: { suggested: ["zh", "en"], rest: [] } },
    { query: "", browser: undefined, recent: [], want: { suggested: ["zh"], rest: ["en"] } },
    { query: "", browser: "zh", recent: ["en"], want: { suggested: ["zh", "en"], rest: [] } },
    { query: "英语", browser: undefined, recent: [], want: { suggested: [], rest: ["en"] } }, // the name in the page's language
    { query: "ENG", browser: undefined, recent: [], want: { suggested: [], rest: ["en"] } }, // its own name, any case
    { query: "zh-cn", browser: undefined, recent: [], want: { suggested: ["zh"], rest: [] } }, // a code
    { query: "klingon", browser: "en", recent: [], want: { suggested: [], rest: [] } },
  ] as const)("$query (browser $browser, recent $recent)", ({ query, browser, recent, want }) => {
    expect(languageChoices(query, "zh", browser, recent, named)).toEqual(want);
  });
});

describe("undoing a language change", () => {
  beforeEach(() => {
    chosen.length = 0;
  });
  const settled = () => new Promise((done) => setTimeout(done, 0));

  it("goes back to the language before, while the toast still offers it", async () => {
    switchLanguage("en", "zh", 1000);
    await settled();
    expect(lastLanguageChange()).toEqual({ from: "zh", to: "en", at: 1000 });
    expect(undoLanguage(1000 + undoMs - 1)).toBe(true);
    await settled();
    expect(chosen).toEqual(["en", "zh"]);
    // the way back is not offered to undo again
    expect(lastLanguageChange()).toBeNull();
    expect(undoLanguage(1000 + undoMs - 1)).toBe(false);
  });

  it("is no longer offered after five seconds", async () => {
    switchLanguage("en", "zh", 1000);
    await settled();
    expect(undoLanguage(1000 + undoMs)).toBe(false);
    expect(chosen).toEqual(["en"]);
  });

  it("the same language is no change", async () => {
    switchLanguage("en", "en", 1000);
    await settled();
    expect(chosen).toEqual([]);
  });
});

describe("the theme", () => {
  it.each([
    { shown: "light", system: "light", want: "dark" },
    { shown: "dark", system: "light", want: "system" }, // back to the system's own look: follow the system again
    { shown: "light", system: "dark", want: "system" },
    { shown: "dark", system: "dark", want: "light" },
  ] as const)("the icon on $shown with the system $system → $want", ({ shown, system, want }) => {
    expect(toggledTheme(shown, system)).toBe(want);
    // a press always shows the other look
    expect(schemeOf(toggledTheme(shown, system), system)).not.toBe(shown);
  });

  it.each([
    { theme: "system", system: "dark", want: "dark" },
    { theme: "system", system: "light", want: "light" },
    { theme: "light", system: "dark", want: "light" },
  ] as const)("$theme with the system $system shows $want", ({ theme, system, want }) => {
    expect(schemeOf(theme, system)).toBe(want);
  });

  it.each(["dark", "light"] as const)("the tide to %s starts off the page and ends past it", (to) => {
    const h = 900;
    const [start, end] = [waterLevel(to, 0, h, 7), waterLevel(to, 1, h, 7)];
    expect(to === "dark" ? start > h && end < 0 : start < 0 && end > h).toBe(true);
    // every frame has as many points, so the browser can tween between them
    const points = (t: number) => newLook(to, t, 1440, h).clip.split(",").length;
    expect(points(0)).toBe(points(0.5));
    expect(points(0.5)).toBe(points(1));
  });
});

describe("rewriting the page", () => {
  const at = (text: string, x = 0, y = 0) => ({ text, x, y });

  it.each([
    { name: "a number", before: at("11,255"), after: "11,255" },
    { name: "money", before: at("¥1,284.60"), after: "¥1,284.60" },
    { name: "a model name", before: at("claude-sonnet-5.5"), after: "claude-sonnet-5.5" },
    { name: "a time", before: at("14:32:07"), after: "14:32:07" },
    { name: "only spaces", before: at("概览"), after: "  " },
  ])("leaves $name alone", ({ before, after }) => {
    expect(planTurn(before, after, 1440, 900, false)).toBeNull();
  });

  it("leaves text marked as not translated alone even when it changes", () => {
    expect(planTurn(at("模型"), "Models", 1440, 900, true)).toBeNull();
  });

  it("rewrites in reading order: down the page first, then across", () => {
    const delay = (x: number, y: number) => planTurn(at("概览", x, y), "Overview", 1440, 900, false)?.delay ?? -1;
    expect(delay(0, 0)).toBe(0);
    expect(delay(1400, 0)).toBeLessThan(delay(0, 200)); // the end of a line before the start of one well below it
    expect(delay(0, 100)).toBeLessThan(delay(100, 100));
    expect(delay(1440, 900)).toBe(400);
  });

  it.each([
    { before: "概览", after: "Overview", short: true },
    {
      before: "过去 1 小时 46 次请求。1 次失败，未计费；1 次换过线路。",
      after: "46 requests in the past hour.",
      short: false,
    },
  ])("$before is a short label: $short", ({ before, after, short }) => {
    expect(planTurn(at(before), after, 1440, 900, false)?.short).toBe(short);
  });
});
