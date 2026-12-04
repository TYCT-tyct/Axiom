// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type LoadingPhase, useLoadingTiming } from "./use-loading-timing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

// Every phase a view drew, in order, as its read goes pending and answers at the given moments.
function timeline(start: boolean) {
  const drawn: LoadingPhase[] = [];
  function View({ pending }: { pending: boolean }) {
    const phase = useLoadingTiming(pending);
    if (drawn.at(-1) !== phase) drawn.push(phase);
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(<View pending={start} />));
  return {
    drawn,
    set: (pending: boolean) => act(() => root.render(<View pending={pending} />)),
    // In steps, so React renders, and schedules the next timer, between them as it would in a browser.
    wait: (ms: number) => {
      for (let gone = 0; gone < ms; gone += 10) act(() => vi.advanceTimersByTime(Math.min(10, ms - gone)));
    },
  };
}

it.each([
  // An answer within 300ms never shows the skeleton, and fades in.
  { answerAt: 120, drawn: ["wait", "arrived"], skeletonFor: 0 },
  { answerAt: 299, drawn: ["wait", "arrived"], skeletonFor: 0 },
  // A slower one shows it from 300ms, and keeps it 400ms however soon the answer comes after.
  { answerAt: 350, drawn: ["wait", "skeleton", "arrived"], skeletonFor: 400 },
  // One slower than that takes it away as it lands.
  { answerAt: 1000, drawn: ["wait", "skeleton", "arrived"], skeletonFor: 700 },
])("answered at $answerAt ms: $drawn", ({ answerAt, drawn, skeletonFor }) => {
  const view = timeline(true);
  view.wait(answerAt);
  view.set(false);
  let shown = view.drawn.includes("skeleton") ? answerAt - 300 : 0;
  while (view.drawn.at(-1) === "skeleton") {
    view.wait(10);
    shown += 10;
  }
  expect(view.drawn).toEqual(drawn);
  expect(shown).toBe(skeletonFor);
});

it("draws an answer there from the start as it is, and waits again when the read goes pending again", () => {
  const view = timeline(false);
  view.set(true);
  view.wait(300);
  view.set(false);
  view.wait(400);
  expect(view.drawn).toEqual(["ready", "wait", "skeleton", "arrived"]);
});
