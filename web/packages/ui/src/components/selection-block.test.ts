// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from "vitest";
import { watchSelection } from "./selection-block";

// jsdom lays nothing out: each item's place in its box comes from this table, and an item missing from it is hidden.
const layout = new Map<Element, { x: number; y: number; w: number; h: number }>();
const at = (_box: HTMLElement, item: HTMLElement) => layout.get(item) ?? null;

let box: HTMLElement;
let items: HTMLElement[];
let stop: () => void;

beforeEach(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  box = document.body.appendChild(document.createElement("nav"));
  items = [0, 1, 2].map((n) => {
    const item = box.appendChild(document.createElement("a"));
    layout.set(item, { x: 0, y: n * 36, w: 200, h: 34 });
    return item;
  });
});

afterEach(() => {
  stop();
  box.remove();
  layout.clear();
});

const block = () => box.querySelector<HTMLElement>("[aria-hidden]");
const select = async (n: number | null) => {
  for (const [k, item] of items.entries()) item.toggleAttribute("aria-current", k === n);
  await Promise.resolve(); // the mutation observer's turn
};
const state = () => ({
  transform: block()?.style.transform,
  height: block()?.style.height,
  on: block()?.hasAttribute("data-on"),
  slide: block()?.hasAttribute("data-slide"),
  marked: box.hasAttribute("data-selection"),
});

it("places the block on the first selection without sliding, then slides it to the next", async () => {
  items[1]?.setAttribute("aria-current", "");
  stop = watchSelection(box, "[aria-current]", at);
  expect(state()).toEqual({ transform: "translate(0px, 36px)", height: "34px", on: true, slide: false, marked: true });
  await select(2);
  expect(state()).toMatchObject({ transform: "translate(0px, 72px)", on: true, slide: true });
});

// A second click while the block is on its way keeps it sliding and gives it the new end; the browser's transition
// then starts from where the block is, not from where it set out.
it("re-routes a slide that is under way", async () => {
  stop = watchSelection(box, "[aria-current]", at);
  await select(0);
  expect(state()).toMatchObject({ transform: "translate(0px)", slide: false });
  await select(2);
  await select(1);
  expect(state()).toMatchObject({ transform: "translate(0px, 36px)", on: true, slide: true });
});

it("fades out with no selection and comes back in place", async () => {
  items[0]?.setAttribute("aria-current", "");
  stop = watchSelection(box, "[aria-current]", at);
  await select(null);
  expect(state()).toMatchObject({ on: false, marked: false });
  await select(2);
  expect(state()).toMatchObject({ transform: "translate(0px, 72px)", on: true, slide: false, marked: true });
});

it("treats a hidden selected item as no selection", async () => {
  items[1]?.setAttribute("aria-current", "");
  layout.delete(items[1] as HTMLElement);
  stop = watchSelection(box, "[aria-current]", at);
  expect(state()).toMatchObject({ on: false, marked: false });
});

it("takes its block away when it stops watching", () => {
  stop = watchSelection(box, "[aria-current]", at);
  stop();
  expect(block()).toBeNull();
  stop = () => {};
});
