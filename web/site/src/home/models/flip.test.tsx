// @vitest-environment jsdom
import { motion } from "@axiom/ui";
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useFlip } from "./flip";

type Played = { item: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions; end: () => void };
let played: Played[];
let host: HTMLElement;
let root: Root;

// jsdom lays nothing out: the list's items stand one under the other, 50px apart, in the order they are drawn.
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  played = [];
  Element.prototype.animate = function (this: Element, keyframes, options) {
    let end = () => {};
    const finished = new Promise<void>((resolve) => {
      end = resolve;
    });
    played.push({ item: this, keyframes: keyframes as Keyframe[], options: options as KeyframeAnimationOptions, end });
    return { finished } as unknown as Animation;
  };
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const at = this.hasAttribute("data-flip") ? [...(this.parentElement?.children ?? [])].indexOf(this) : 0;
    const top = this.hasAttribute("data-flip") ? at * 50 : 0;
    return { top, left: 0, width: 300, height: 50, bottom: top + 50, right: 300, x: 0, y: top } as DOMRect;
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (Element.prototype as { animate?: unknown }).animate;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function List({ ids }: { ids: string[] }) {
  const list = useRef<HTMLDivElement>(null);
  useFlip(list, ids.join(" "));
  return (
    <div ref={list}>
      {ids.map((id) => (
        <div key={id} data-flip={id}>
          {id}
        </div>
      ))}
    </div>
  );
}
const draw = (ids: string[]) => act(async () => root.render(<List ids={ids} />));
const of = (text: string) => played.filter((one) => one.item.textContent === text);

it("plays nothing the first time the list is drawn", async () => {
  await draw(["a", "b"]);
  expect(played).toEqual([]);
});

it("moves a kept item 200ms on the tide and fades a new one in 200ms with 60ms of delay", async () => {
  await draw(["a", "b"]);
  await draw(["b", "a", "c"]);
  const [move] = of("a");
  expect(move?.keyframes[0]).toEqual({ transform: "translate(0px, -50px)" });
  expect(move?.options).toMatchObject({ duration: motion.ms.base, easing: motion.ease.tide });
  const [fresh] = of("c");
  expect(fresh?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  expect(fresh?.options).toMatchObject({ duration: motion.ms.base, delay: 60, easing: motion.ease.inWater });
});

it("lets an item that left fade out 120ms where it stood, as a copy nothing can reach, and removes the copy", async () => {
  await draw(["a", "b", "c"]);
  await draw(["a", "c"]);
  const [leave] = of("b");
  expect(leave?.options).toMatchObject({ duration: motion.ms.hover, easing: motion.ease.outWater });
  const ghost = leave?.item as HTMLElement;
  expect(host.contains(ghost)).toBe(true);
  expect(ghost.hasAttribute("data-flip")).toBe(false);
  expect(ghost.getAttribute("aria-hidden")).toBe("true");
  expect(ghost.hasAttribute("inert")).toBe(true);
  expect(ghost.style.top).toBe("50px");
  expect(ghost.style.pointerEvents).toBe("none");
  await act(async () => leave?.end());
  expect(host.contains(ghost)).toBe(false);
});

it("plays nothing for the items of a list too long to copy", async () => {
  const many = Array.from({ length: 81 }, (_, n) => `m${n}`);
  await draw(many);
  await draw(many.slice(1));
  expect(played.filter((one) => one.options.duration === motion.ms.hover)).toEqual([]);
});
