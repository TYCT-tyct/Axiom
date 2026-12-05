import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";

// When a view waiting for its data shows the loading look (POLISH.md 「加载」): an answer within quietMs never shows it,
// so a quick one does not flash; once shown it stays leastMs, so it does not blink; what arrives then fades in.
const quietMs = 300;
const leastMs = 400;

// wait: pending, nothing drawn yet. skeleton: the loading look. arrived: the answer came after a wait, fade it in.
// ready: the answer was there from the start (a cached read), shown as it is.
export type LoadingPhase = "wait" | "skeleton" | "arrived" | "ready";

// One wait is one clock, even when the look passes from one component to another in the same place: the router's
// pending page to the page, a code-split part's fallback to the part. A LoadingSlot is that place (the page area, a
// Suspense boundary). A stand-in that leaves it hands over the moment its look first showed; a view mounting in the same
// slot in the same commit takes it and goes on with the look instead of starting its quiet moments again (a blank gap)
// or dropping it before leastMs (a flash). Only the slot's own views take it: a view inside another view's content is
// out of the slot (Loading closes it), and a view elsewhere is in no slot or another. React removes the leaving stand-in
// before it runs the layout effects of what replaces it, and the hand-over lasts until the commit's end.
type Slot = { since?: number };
const SlotContext = createContext<Slot | null>(null);

export function LoadingSlot({ children }: { children: ReactNode }) {
  const [slot] = useState<Slot>(() => ({}));
  return <SlotContext value={slot}>{children}</SlotContext>;
}

// What a view puts around its own content, which is no longer the slot's to take.
export function OutOfSlot({ children }: { children: ReactNode }) {
  return <SlotContext value={null}>{children}</SlotContext>;
}

// useHandOver makes a stand-in hand its clock to its slot as it leaves; since is read as it leaves.
export function useHandOver(since: () => number | undefined) {
  const slot = useContext(SlotContext);
  const read = useRef(since);
  read.current = since;
  useLayoutEffect(
    () => () => {
      const at = read.current();
      if (!slot || at === undefined) return;
      slot.since = at;
      queueMicrotask(() => {
        slot.since = undefined;
      });
    },
    [slot],
  );
}

export function useLoadingTiming(pending: boolean): { phase: LoadingPhase; since: number } {
  const [state, setState] = useState<{ phase: LoadingPhase; since: number }>(() => ({
    phase: pending ? "wait" : "ready",
    since: 0,
  }));
  const [ticks, tick] = useState(0);
  const { phase, since } = state;
  const held = phase === "skeleton" && Date.now() - since < leastMs;
  // The phase follows pending in the same render (React's state adjusted while rendering), so a view never draws its
  // answer for a render after the read went pending again, nor a blank one after the answer came.
  let next = phase;
  if (pending && (phase === "arrived" || phase === "ready")) next = "wait";
  if (!pending && (phase === "wait" || (phase === "skeleton" && !held))) next = "arrived";
  if (next !== phase) setState({ phase: next, since });

  // A view that mounts in its slot as the slot's stand-in leaves takes over its clock; this runs before the browser paints.
  const slot = useContext(SlotContext);
  useLayoutEffect(() => {
    const taken = slot?.since;
    if (taken !== undefined) setState({ phase: "skeleton", since: taken });
  }, [slot]);

  useEffect(() => {
    if (phase === "wait") {
      const timer = setTimeout(() => setState({ phase: "skeleton", since: Date.now() }), quietMs);
      return () => clearTimeout(timer);
    }
    if (held) {
      const timer = setTimeout(() => tick((n) => n + 1), since + leastMs - Date.now());
      return () => clearTimeout(timer);
    }
    // ticks re-arms the timer when it fires a millisecond before Date.now() reaches since + leastMs: held is then still
    // true with nothing else changed, and without it nothing would render again to take the look away.
  }, [phase, held, since, ticks]);
  return { phase: next, since };
}
