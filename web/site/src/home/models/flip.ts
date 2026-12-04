import { motion } from "@axiom/ui";
import { type RefObject, useLayoutEffect, useRef } from "react";

// A list longer than this is not animated item by item (the board stops at the same number).
const longest = 80;
// How far past the window an item still counts as in view.
const margin = 200;
// How long a new item waits for the ones that stay to get out of its way.
const enterDelay = 60;

type Seen = { rect: DOMRect; el: HTMLElement };

const inView = (rect: DOMRect) => rect.bottom > -margin && rect.top < window.innerHeight + margin;

// A copy of an item that left, put where it stood, that fades out and goes: the list has already drawn without it. It is
// out of the way of everything (absolutely placed, no pointer, hidden from assistive technology), so the list's own
// layout is the one it would have without it. The box is the list's own, positioned.
function fadeOut(box: HTMLElement, gone: Seen) {
  const ghost = gone.el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("data-flip");
  ghost.setAttribute("aria-hidden", "true");
  ghost.toggleAttribute("inert", true);
  const at = box.getBoundingClientRect();
  Object.assign(ghost.style, {
    position: "absolute",
    top: `${gone.rect.top - at.top}px`,
    left: `${gone.rect.left - at.left}px`,
    width: `${gone.rect.width}px`,
    margin: "0",
    pointerEvents: "none",
  });
  box.append(ghost);
  const remove = () => ghost.remove();
  ghost
    .animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: motion.ms.hover,
      easing: motion.ease.outWater,
      fill: "forwards",
    })
    .finished.then(remove, remove);
}

// An item that stays moves from where it was to where it is; a new one fades in.
function play(item: HTMLElement, was: DOMRect | undefined, now: DOMRect) {
  if (!was) {
    item.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: motion.ms.base,
      delay: enterDelay,
      easing: motion.ease.inWater,
      fill: "backwards",
    });
  } else if (was.top !== now.top || was.left !== now.left) {
    item.animate(
      [{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: "none" }],
      {
        duration: motion.ms.base,
        easing: motion.ease.tide,
      },
    );
  }
}

// Whether a change from one drawing of the list to the next is played: not the first drawing, not a list too long to
// copy item by item, and not where there is no Web Animations (jsdom).
const playable = (before: number, after: number) =>
  before > 0 && before <= longest && after <= longest && typeof Element.prototype.animate === "function";

// useFlip slides the items of a list to their new places when the list reorders (200ms, the tide), fades in the ones that
// are new, and fades out the ones that left (FLIP: measure before, measure after, play the difference back). Items carry
// data-flip with a stable key; only transform and opacity move, so the layout never animates. The list's element must be
// positioned, for the copies of the items that left.
export function useFlip(root: RefObject<HTMLElement | null>, order: string) {
  const places = useRef(new Map<string, Seen>());
  useLayoutEffect(() => {
    const box = root.current;
    const items = [...(box?.querySelectorAll<HTMLElement>("[data-flip]") ?? [])];
    const before = places.current;
    const after = new Map(
      items.map((item) => [item.dataset.flip ?? "", { rect: item.getBoundingClientRect(), el: item }] as const),
    );
    if (box && playable(before.size, items.length)) {
      for (const [key, now] of after) play(now.el, before.get(key)?.rect, now.rect);
      for (const [key, gone] of before) if (!after.has(key) && inView(gone.rect)) fadeOut(box, gone);
    }
    places.current = after;
  }, [order]);
}
