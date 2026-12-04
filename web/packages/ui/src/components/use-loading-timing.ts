import { useEffect, useState } from "react";

// When a view waiting for its data shows the loading look (POLISH.md 「加载」): an answer within quietMs never shows it,
// so a quick one does not flash; once shown it stays leastMs, so it does not blink; what arrives then fades in.
const quietMs = 300;
const leastMs = 400;

// wait: pending, nothing drawn yet. skeleton: the loading look. arrived: the answer came after a wait, fade it in.
// ready: the answer was there from the start (a cached read), shown as it is.
export type LoadingPhase = "wait" | "skeleton" | "arrived" | "ready";

export function useLoadingTiming(pending: boolean): LoadingPhase {
  const [phase, setPhase] = useState<LoadingPhase>(pending ? "wait" : "ready");
  // Whether the skeleton has not yet stayed its leastMs.
  const [held, setHeld] = useState(false);
  // The phase follows pending in the same render (React's state adjusted while rendering), so a view never draws its
  // answer for a render after the read went pending again, nor a blank one after the answer came.
  let next = phase;
  if (pending && (phase === "arrived" || phase === "ready")) next = "wait";
  if (!pending && (phase === "wait" || (phase === "skeleton" && !held))) next = "arrived";
  if (next !== phase) setPhase(next);

  useEffect(() => {
    if (phase === "wait") {
      const timer = setTimeout(() => {
        setPhase("skeleton");
        setHeld(true);
      }, quietMs);
      return () => clearTimeout(timer);
    }
    if (phase === "skeleton" && held) {
      const timer = setTimeout(() => setHeld(false), leastMs);
      return () => clearTimeout(timer);
    }
  }, [phase, held]);
  return next;
}
