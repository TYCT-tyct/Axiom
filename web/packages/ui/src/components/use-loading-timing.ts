import { useEffect, useLayoutEffect, useState } from "react";

// When a view waiting for its data shows the loading look (POLISH.md 「加载」): an answer within quietMs never shows it,
// so a quick one does not flash; once shown it stays leastMs, so it does not blink; what arrives then fades in.
const quietMs = 300;
const leastMs = 400;

// wait: pending, nothing drawn yet. skeleton: the loading look. arrived: the answer came after a wait, fade it in.
// ready: the answer was there from the start (a cached read), shown as it is.
export type LoadingPhase = "wait" | "skeleton" | "arrived" | "ready";

// One wait is one clock, even when the look passes from one component to another: the router's pending page to the
// page's own views, a code-split part's fallback to the part. A skeleton leaving the screen hands over the moment it
// was first shown; a view mounting in the same commit takes it, and goes on with the look already on screen instead of
// starting its quiet moments again (a blank gap) or dropping it before leastMs (a flash). React removes the leaving
// skeleton before it runs the layout effects of what replaces it, and the hand-over lasts until the commit's end.
let handedOver: number | undefined;

export function handOver(since: number) {
  if (handedOver === undefined) queueMicrotask(() => (handedOver = undefined));
  handedOver = Math.min(handedOver ?? since, since);
}

export function useLoadingTiming(pending: boolean): { phase: LoadingPhase; since: number } {
  const [state, setState] = useState<{ phase: LoadingPhase; since: number }>(() => ({
    phase: pending ? "wait" : "ready",
    since: 0,
  }));
  const [, tick] = useState(0);
  const { phase, since } = state;
  const held = phase === "skeleton" && Date.now() - since < leastMs;
  // The phase follows pending in the same render (React's state adjusted while rendering), so a view never draws its
  // answer for a render after the read went pending again, nor a blank one after the answer came.
  let next = phase;
  if (pending && (phase === "arrived" || phase === "ready")) next = "wait";
  if (!pending && (phase === "wait" || (phase === "skeleton" && !held))) next = "arrived";
  if (next !== phase) setState({ phase: next, since });

  // A view that mounts as a skeleton leaves takes over its clock; this runs before the browser paints.
  useLayoutEffect(() => {
    const taken = handedOver;
    if (taken !== undefined) setState({ phase: "skeleton", since: taken });
  }, []);

  useEffect(() => {
    if (phase === "wait") {
      const timer = setTimeout(() => setState({ phase: "skeleton", since: Date.now() }), quietMs);
      return () => clearTimeout(timer);
    }
    if (held) {
      const timer = setTimeout(() => tick((n) => n + 1), since + leastMs - Date.now());
      return () => clearTimeout(timer);
    }
  }, [phase, held, since]);
  return { phase: next, since };
}
