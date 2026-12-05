// @vitest-environment jsdom

import { searchKeys } from "@axiom/ui";
import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import type { Visitor } from "./public-session";
import { Topbar } from "./topbar";

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: get, POST: post },
}));

const ok = (data: unknown) => ({ data, response: new Response() });
const model = (id: string, name: string) => ({ id, name, author: id.split("/")[0] });
const catalogue = [model("anthropic/sonnet", "Claude Sonnet"), model("openai/gpt", "GPT"), model("acme/zeta", "Zeta")];
// this week's figures: GPT the most used, Zeta without a figure
const week = {
  through: "2026-12-03",
  data: [
    { model: "anthropic/sonnet", tokens_week: 300 },
    { model: "openai/gpt", tokens_week: 900 },
  ],
};
const answer = (stats: () => Promise<unknown>) => (path: string) =>
  path.endsWith("/models/stats") ? stats() : Promise.resolve(ok({ data: catalogue }));

const guest: Visitor = { status: "guest", confirmed: true };
const member: Visitor = {
  status: "member",
  session: { user: { email: "lin@example.com" } } as Extract<Visitor, { status: "member" }>["session"],
  signOut: () => {},
};

let host: HTMLElement;
let root: Root;

beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  localStorage.setItem("axiom.language", "en");
  startI18n("site", { en, zh });
  window.history.replaceState(null, "", "/rankings/speed");
  get.mockImplementation(answer(async () => ok(week)));
  post.mockResolvedValue(ok({}));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  get.mockReset();
  post.mockReset();
  vi.unstubAllGlobals();
});

async function mount(visitor: Visitor, join = true) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <Topbar visitor={visitor} name="Axiom" join={join} onSignIn={() => {}} />
      </I18nextProvider>,
    ),
  );
}

const bar = () => host.querySelector("header") as HTMLElement;
// what the bar offers, by its controls' names in the order they come
const controls = () =>
  [...bar().querySelectorAll<HTMLElement>(":scope > div a, :scope > div button")].map(
    (el) => el.getAttribute("aria-label") ?? el.textContent?.trim(),
  );
const dialog = (label: string) => document.querySelector<HTMLDialogElement>(`dialog[aria-label="${label}"]`);
const press = async (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const type = async (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const key = async (target: EventTarget, init: KeyboardEventInit) =>
  act(async () => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

describe("the bar's controls", () => {
  it.each([
    {
      name: "a guest: search, the pages, language, theme, sign in, sign up, the phone's menu",
      visitor: guest,
      join: true,
      want: [
        `Search${searchKeys()}`,
        "Search",
        "Models",
        "Rankings",
        "Docs",
        "Choose a language, now English",
        "Switch to dark",
        "Sign in",
        "Sign up",
        "Menu",
      ],
    },
    {
      name: "a guest of a site that takes nobody new: signing in is the way in",
      visitor: guest,
      join: false,
      want: [
        `Search${searchKeys()}`,
        "Search",
        "Models",
        "Rankings",
        "Docs",
        "Choose a language, now English",
        "Switch to dark",
        "Sign in",
        "Menu",
      ],
    },
    {
      name: "a member: search, the pages, the console and the avatar, no language or theme",
      visitor: member,
      join: true,
      want: [`Search${searchKeys()}`, "Search", "Models", "Rankings", "Docs", "Console", "My account", "Menu"],
    },
  ])("$name", async ({ visitor, join, want }) => {
    await mount(visitor, join);
    expect(controls()).toEqual(want);
  });

  it("marks the group of the page it is on, and that page in its menu", async () => {
    await mount(guest);
    const rankings = bar().querySelector('[data-nav-group="rankings"]');
    expect(rankings?.getAttribute("aria-current")).toBe("page");
    expect(bar().querySelector('[data-nav-group="models"]')?.getAttribute("aria-current")).toBeNull();
    await press(rankings);
    expect(bar().querySelector('[data-nav-panel] [aria-current="page"]')?.textContent).toBe("Speed rankings");
  });

  it("counts the published models in the models menu", async () => {
    await mount(guest);
    await act(async () => bar().dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    await act(async () => bar().dispatchEvent(new FocusEvent("focusin", { bubbles: true })));
    await press(bar().querySelector('[data-nav-group="models"]'));
    const rows = [...bar().querySelectorAll("[data-nav-panel] a")].map((a) => a.textContent);
    expect(rows).toEqual(["All models3", "Routes", "Discover", "Compare"]);
  });
});

describe("the search", () => {
  it("⌘K or Ctrl+K anywhere opens it, and again closes it", async () => {
    await mount(guest);
    await key(document.body, { key: "k", metaKey: true });
    expect(dialog("Search")?.open).toBe(true);
    await key(document.body, { key: "K", ctrlKey: true });
    expect(dialog("Search")?.open).toBe(false);
  });

  it("filters as it is typed, moves with the arrows and opens the chosen row", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/rankings/speed", assign });
    await mount(guest);
    await press(bar().querySelector("button[aria-haspopup=dialog]"));
    const input = dialog("Search")?.querySelector("input") as HTMLInputElement;
    const options = () => [...(dialog("Search")?.querySelectorAll('[role="option"]') ?? [])];
    expect(options().map((o) => o.querySelector("b")?.textContent)).toEqual([
      "GPT",
      "Claude Sonnet",
      "All models",
      "Routes",
      "Discover",
      "Compare",
      "Quick start",
      "API reference",
    ]);
    await type(input, "anthropic");
    expect(options().map((o) => o.querySelector("b")?.textContent)).toEqual(["Claude Sonnet"]);
    await type(input, "rank");
    expect(options().map((o) => o.querySelector("b")?.textContent)).toEqual(["Model rankings", "Speed rankings"]);
    await key(input, { key: "ArrowDown" });
    expect(options().map((o) => o.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    await key(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0]?.id);
    await key(input, { key: "Enter" });
    expect(assign).toHaveBeenCalledWith("/rankings/models");
  });

  it("with nothing typed offers the week's most used models as chips, and a chip searches for its model", async () => {
    await mount(guest);
    await press(bar().querySelector("button[aria-haspopup=dialog]"));
    const panel = dialog("Search") as HTMLDialogElement;
    const chips = () =>
      [...panel.querySelectorAll("button")].filter((b) => ["GPT", "Claude Sonnet"].includes(b.textContent ?? ""));
    expect(panel.textContent).toContain("Hot this week");
    expect(chips().map((b) => b.textContent)).toEqual(["GPT", "Claude Sonnet"]);
    await press(chips()[1]);
    expect((panel.querySelector("input") as HTMLInputElement).value).toBe("Claude Sonnet");
    expect([...panel.querySelectorAll('[role="option"] b')].map((b) => b.textContent)).toEqual(["Claude Sonnet"]);
  });

  it("orders the models a query finds by the week, those without a figure last", async () => {
    await mount(guest);
    await press(bar().querySelector("button[aria-haspopup=dialog]"));
    await type(dialog("Search")?.querySelector("input") as HTMLInputElement, "t");
    const names = [...(dialog("Search")?.querySelectorAll('[role="option"] b') ?? [])].map((b) => b.textContent);
    expect(names.slice(0, 3)).toEqual(["GPT", "Claude Sonnet", "Zeta"]);
  });

  it.each([
    {
      name: "while the week's figures are on their way",
      stats: () => new Promise(() => {}),
      note: "Loading the models…",
    },
    {
      name: "when the week's figures failed",
      stats: () => Promise.reject(new Error("down")),
      note: "The models did not load. Close the search and open it again to retry.",
    },
  ])("with nothing typed, says so $name instead of ranking or showing no models", async ({ stats, note }) => {
    get.mockImplementation(answer(stats));
    await mount(guest);
    await press(bar().querySelector("button[aria-haspopup=dialog]"));
    const panel = dialog("Search") as HTMLDialogElement;
    expect(panel.querySelector('[role="status"]')?.textContent).toBe(note);
    expect(panel.textContent).not.toContain("Hot this week");
    expect(panel.textContent).not.toContain("Nothing found");
    expect([...panel.querySelectorAll('[role="option"] b')].map((b) => b.textContent)).toEqual([
      "All models",
      "Routes",
      "Discover",
      "Compare",
      "Quick start",
      "API reference",
    ]);
  });

  it.each([
    ["quick", "/docs/quickstart"],
    ["api ref", "/docs/api"],
    ["routes and", "/docs/routing-billing"],
    ["faq", "/docs/faq"],
  ])("opens the doc entry for %j at its own path", async (typed, path) => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/rankings/speed", assign });
    await mount(guest);
    await press(bar().querySelector("button[aria-haspopup=dialog]"));
    const input = dialog("Search")?.querySelector("input") as HTMLInputElement;
    await type(input, typed);
    await key(input, { key: "Enter" });
    expect(assign).toHaveBeenCalledWith(path);
  });

  it("finding nothing offers to tell us the model, and sends what was typed", async () => {
    await mount(member);
    await press(bar().querySelector("button[aria-haspopup=dialog]"));
    await type(dialog("Search")?.querySelector("input") as HTMLInputElement, "kimi k3");
    expect(dialog("Search")?.textContent).toContain("Nothing found for “kimi k3”.");
    await press(
      [...(dialog("Search")?.querySelectorAll("button") ?? [])].find(
        (b) => b.textContent === "Tell us which model you need",
      ),
    );
    const form = dialog("Tell us which model you need");
    expect(form?.open).toBe(true);
    expect(form?.querySelector("textarea")?.value).toBe("kimi k3");
    await act(async () => form?.querySelector("form")?.requestSubmit());
    expect(post).toHaveBeenCalledWith("/api/console/v1/feedback", {
      body: { kind: "model", text: "kimi k3", page: window.location.pathname, model_id: undefined },
    });
    expect(form?.textContent).toContain("Got it, thank you.");
  });
});

// The browser reads Chinese on a page kept in English: the bubble offers Chinese under the language button, only to a
// guest the server confirmed and only where the bar shows the button; nothing is kept for a bubble never shown.
describe("the browser's language bubble", () => {
  const wideBar = (wide: boolean) =>
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: wide && query.includes("640px"),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );

  it.each([
    { name: "a confirmed guest on a wide bar is offered it", visitor: guest, wide: true, offered: true },
    { name: "a phone's bar, which keeps the language in its menu", visitor: guest, wide: false, offered: false },
    {
      name: "a guest the server did not confirm (a timeout, a 500)",
      visitor: { status: "guest", confirmed: false } as Visitor,
      wide: true,
      offered: false,
    },
    { name: "a member", visitor: member, wide: true, offered: false },
  ])("$name", async ({ visitor, wide, offered }) => {
    vi.useFakeTimers();
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["zh-CN"]);
    wideBar(wide);
    await mount(visitor);
    await act(async () => vi.advanceTimersByTime(900));
    const offer = [...bar().querySelectorAll("button")].find((b) => b.textContent === "切换到简体中文");
    expect(offer !== undefined).toBe(offered);
    await act(async () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(localStorage.getItem("axiom.languageBubble") !== null).toBe(offered);
    localStorage.removeItem("axiom.languageBubble");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
});

describe("the phone's menu", () => {
  it("lists both groups and the docs, and a guest's language, theme and way in", async () => {
    await mount(guest);
    await press(bar().querySelector('button[aria-label="Menu"]'));
    const sheet = dialog("Menu") as HTMLDialogElement;
    expect([...sheet.querySelectorAll("a")].map((a) => a.textContent)).toEqual([
      "All models3",
      "Routes",
      "Discover",
      "Compare",
      "Model rankings",
      "Speed rankings",
      "Evaluations",
      "Docs",
      "Sign in",
    ]);
    await press([...sheet.querySelectorAll("button")].find((b) => b.textContent === "English"));
    expect(sheet.querySelector('input[type="search"], input')).not.toBeNull();
  });
});
