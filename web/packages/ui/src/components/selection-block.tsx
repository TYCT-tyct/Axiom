import { type RefCallback, useCallback } from "react";
import s from "./selection-block.module.css";

type Place = { x: number; y: number; w: number; h: number };

// Where an item sits in its box's padding box, scrolled-away content included, which is where an absolutely placed
// child at the box's origin lands; null when the item is not laid out (hidden).
function placeIn(box: HTMLElement, item: HTMLElement): Place | null {
  if (!item.offsetHeight) return null;
  const outer = box.getBoundingClientRect();
  const inner = item.getBoundingClientRect();
  return {
    x: inner.left - outer.left - box.clientLeft + box.scrollLeft,
    y: inner.top - outer.top - box.clientTop + box.scrollTop,
    w: inner.width,
    h: inner.height,
  };
}

const same = (a: Place, b: Place) =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 0.5;

// watchSelection draws a box's selection as one block behind its items (POLISH.md「换页」, the boards' axSlide): the
// first time it appears it is put in place, when the selection moves it slides from wherever it is to the new item (a
// CSS transition, so a second move half-way re-routes from the block's current place), and it fades out while nothing
// is selected, after which it appears in place again. The box is marked data-selection while the block shows, for the
// selected item to drop its own background. A change of size (the box or the item resizing) puts the block in place,
// so it follows a folding sidebar frame by frame. The box must be the block's containing block.
export function watchSelection(box: HTMLElement, selector: string, at = placeIn): () => void {
  const block = document.createElement("i");
  block.className = s.block as string;
  block.setAttribute("aria-hidden", "true");
  // last, so the items keep their :first-child; z-index puts it behind them
  box.append(block);
  let shown: Place | null = null;
  let item: HTMLElement | null = null;
  const sizes = new ResizeObserver(() => place(false));
  const place = (slide: boolean) => {
    const next = box.querySelector<HTMLElement>(selector);
    if (next !== item) {
      if (item) sizes.unobserve(item);
      if (next) sizes.observe(next);
      item = next;
    }
    const to = next && at(box, next);
    if (!to) {
      shown = null;
      block.removeAttribute("data-on");
      box.removeAttribute("data-selection");
      return;
    }
    if (shown && same(shown, to)) return;
    block.toggleAttribute("data-slide", slide && shown !== null);
    block.style.transform = `translate(${to.x}px, ${to.y}px)`;
    block.style.width = `${to.w}px`;
    block.style.height = `${to.h}px`;
    block.setAttribute("data-on", "");
    box.setAttribute("data-selection", "");
    shown = to;
  };
  // React and the boards mark the selected item by these; the block's own attributes are not among them.
  const changes = new MutationObserver(() => place(true));
  place(false);
  changes.observe(box, {
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: ["class", "aria-current", "aria-selected", "hidden"],
  });
  sizes.observe(box);
  return () => {
    changes.disconnect();
    sizes.disconnect();
    block.remove();
    box.removeAttribute("data-selection");
  };
}

// useSelectionBlock is watchSelection as a ref for the box: the block lives as long as the box element does.
export function useSelectionBlock(selector: string): RefCallback<HTMLElement> {
  return useCallback((box: HTMLElement | null) => (box ? watchSelection(box, selector) : undefined), [selector]);
}
