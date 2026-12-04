import { type RefObject, useLayoutEffect, useRef } from "react";

// useFlip slides the items of a list to their new places when the list reorders, and fades in the ones that are new
// (FLIP: measure before, measure after, play the difference back). Items carry data-flip with a stable key; only
// transform and opacity move, so the layout never animates.
export function useFlip(root: RefObject<HTMLElement | null>, order: string) {
  const places = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const items = [...(root.current?.querySelectorAll<HTMLElement>("[data-flip]") ?? [])];
    const before = places.current;
    const after = new Map<string, DOMRect>();
    for (const item of items) {
      const key = item.dataset.flip ?? "";
      const now = item.getBoundingClientRect();
      after.set(key, now);
      if (before.size === 0 || typeof item.animate !== "function") continue;
      const was = before.get(key);
      if (!was) {
        item.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
      } else if (was.top !== now.top || was.left !== now.left) {
        item.animate(
          [{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: "none" }],
          { duration: 320, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
        );
      }
    }
    places.current = after;
  }, [order]);
}
