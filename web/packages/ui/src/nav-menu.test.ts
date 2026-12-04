// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type NavMenuState, navMenu, navTiming } from "./nav-menu";

// A bar as the pages draw it: the two triggers, the docs link, something else on the bar, and the one panel with the
// open group's rows.
let root: HTMLElement;
let outside: HTMLElement;
let states: NavMenuState[];
let detach: () => void;

const el = (selector: string) => root.querySelector<HTMLElement>(selector) as HTMLElement;
const models = () => el('[data-nav-group="models"]');
const rankings = () => el('[data-nav-group="rankings"]');
const rows = () => [...root.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const open = () => states.at(-1)?.group ?? null;

function point(target: HTMLElement, pointerType = "mouse") {
  target.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType }));
}
function press(target: HTMLElement, keyboard = false) {
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: keyboard ? 0 : 1 }));
}
function key(target: HTMLElement, name: string) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
}
const wait = (ms: number) => vi.advanceTimersByTime(ms);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <header id="bar">
      <button data-nav-group="models">Models</button><button data-nav-group="rankings">Rankings</button>
      <a href="/docs" id="docs">Docs</a><span id="other">x</span>
      <div data-nav-panel><a role="menuitem" href="/a">a</a><a role="menuitem" href="/b">b</a><a role="menuitem" href="/c">c</a></div>
    </header>
    <main id="page">page</main>`;
  root = document.getElementById("bar") as HTMLElement;
  outside = document.getElementById("page") as HTMLElement;
  states = [];
  detach = navMenu(root, (state) => states.push(state));
});

afterEach(() => {
  detach();
  vi.useRealTimers();
});

describe("the pointer", () => {
  it("opens a menu only after resting on its trigger, so sweeping across the bar opens none", () => {
    point(models());
    wait(navTiming.intent - 10);
    expect(open()).toBeNull();
    point(el("#other"));
    wait(navTiming.intent);
    expect(open()).toBeNull();
    point(rankings());
    wait(navTiming.intent);
    expect(open()).toBe("rankings");
    expect(rankings().getAttribute("aria-expanded")).toBe("true");
  });

  it("moves the open menu straight to the other trigger, without closing between", () => {
    point(models());
    wait(navTiming.intent);
    const before = states.length;
    point(rankings());
    expect(states.slice(before).map((state) => state.group)).toEqual(["rankings"]);
    expect(models().getAttribute("aria-expanded")).toBe("false");
  });

  it("closes a while after the pointer leaves, unless it goes into the panel", () => {
    point(models());
    wait(navTiming.intent);
    point(el("#other"));
    wait(navTiming.linger - 20);
    point(el("[data-nav-panel] a"));
    wait(navTiming.linger * 2);
    expect(open()).toBe("models");
    point(el("#docs"));
    wait(navTiming.linger);
    expect(open()).toBeNull();
  });

  it.each(["touch", "pen"])("ignores a %s resting on a trigger: only a press opens", (pointerType) => {
    point(models(), pointerType);
    wait(navTiming.intent * 2);
    expect(open()).toBeNull();
    press(models());
    expect(open()).toBe("models");
  });
});

describe("a press", () => {
  it("opens and closes the menu", () => {
    press(models());
    expect(open()).toBe("models");
    wait(navTiming.grace);
    press(models());
    expect(open()).toBeNull();
  });

  it("does not close a menu the pointer opened a moment ago", () => {
    point(models());
    wait(navTiming.intent);
    press(models());
    expect(open()).toBe("models");
    wait(navTiming.grace);
    press(models());
    expect(open()).toBeNull();
  });

  it("outside the bar and the panel closes the menu", () => {
    press(rankings());
    outside.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(open()).toBeNull();
  });
});

describe("the keyboard", () => {
  it.each(["Enter", "ArrowDown"])("%s on a trigger opens its menu on the first row", (name) => {
    models().focus();
    if (name === "Enter") press(models(), true);
    else key(models(), name);
    expect(open()).toBe("models");
    wait(20);
    expect(document.activeElement).toBe(rows()[0]);
  });

  it("moves through the rows, round the ends, and to either end", () => {
    key(models(), "ArrowDown");
    wait(20);
    const steps: [string, number][] = [
      ["ArrowDown", 1],
      ["ArrowDown", 2],
      ["ArrowDown", 0],
      ["ArrowUp", 2],
      ["Home", 0],
      ["End", 2],
    ];
    for (const [name, want] of steps) {
      key(document.activeElement as HTMLElement, name);
      expect(rows().indexOf(document.activeElement as HTMLElement)).toBe(want);
    }
  });

  it("Escape closes the menu and goes back to its trigger", () => {
    key(rankings(), "ArrowDown");
    wait(20);
    key(rows()[1] as HTMLElement, "Escape");
    expect(open()).toBeNull();
    expect(document.activeElement).toBe(rankings());
  });

  it("Tab out of the panel closes the menu", () => {
    key(models(), "ArrowDown");
    wait(20);
    key(rows()[0] as HTMLElement, "Tab");
    expect(open()).toBeNull();
  });

  it("the side arrows go to the other trigger, taking an open menu along", () => {
    models().focus();
    key(models(), "ArrowRight");
    expect(document.activeElement).toBe(rankings());
    expect(open()).toBeNull();
    press(rankings(), true);
    key(rankings(), "ArrowLeft");
    expect(document.activeElement).toBe(models());
    expect(open()).toBe("models");
  });
});
