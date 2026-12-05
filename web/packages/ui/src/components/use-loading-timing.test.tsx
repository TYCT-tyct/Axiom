// @vitest-environment jsdom
import { act, type ReactNode, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { routerDefaults } from "./app-shell";
import { Loading } from "./skeleton";
import { LoadingState } from "./states";
import { type LoadingPhase, LoadingSlot, useLoadingTiming } from "./use-loading-timing";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

// In steps, so React renders, and schedules the next timer, between them as it would in a browser.
const wait = (ms: number) => {
  for (let gone = 0; gone < ms; gone += 10) act(() => vi.advanceTimersByTime(Math.min(10, ms - gone)));
};

function mount(node: ReactNode) {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root.render(node));
  return (next: ReactNode) => act(() => root.render(next));
}

// Every phase a view drew, in order, as its read goes pending and answers at the given moments.
function timeline(start: boolean) {
  const drawn: LoadingPhase[] = [];
  function View({ pending }: { pending: boolean }) {
    const { phase } = useLoadingTiming(pending);
    if (drawn.at(-1) !== phase) drawn.push(phase);
    return null;
  }
  const set = mount(<View pending={start} />);
  return { drawn, set: (pending: boolean) => set(<View pending={pending} />) };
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
  wait(answerAt);
  view.set(false);
  let shown = view.drawn.includes("skeleton") ? answerAt - 300 : 0;
  while (view.drawn.at(-1) === "skeleton") {
    wait(10);
    shown += 10;
  }
  expect(view.drawn).toEqual(drawn);
  expect(shown).toBe(skeletonFor);
});

// A browser's timer can fire a millisecond before Date.now() reaches its due time. The look must still leave: nothing
// else renders once the data has settled, so a timer that gave up would leave the skeleton up for good.
it("takes the look away when the timer fires a millisecond early", () => {
  const view = timeline(true);
  wait(350);
  view.set(false);
  vi.setSystemTime(Date.now() - 1);
  wait(1000);
  expect(view.drawn).toEqual(["wait", "skeleton", "arrived"]);
});

it("draws an answer there from the start as it is, and waits again when the read goes pending again", () => {
  const view = timeline(false);
  view.set(true);
  wait(300);
  view.set(false);
  wait(400);
  expect(view.drawn).toEqual(["ready", "wait", "skeleton", "arrived"]);
});

const look = () => document.querySelector("[data-loading]") !== null;
const answer = () => document.querySelector("#answer") !== null;
const Answer = () => <p id="answer">{"answer"}</p>;

// A part's fallback (a code-split part) stands in until the part is there; the part's own view, mounting as the fallback
// leaves at 350ms, keeps the look on until 400ms after it first showed, then fades in: no 50ms flash.
it("keeps a fallback's look its least time through the part that replaces it", () => {
  const set = mount(
    <LoadingSlot>
      <LoadingState />
    </LoadingSlot>,
  );
  wait(350);
  expect(look()).toBe(true);
  set(
    <LoadingSlot>
      <Loading pending={false}>{() => <Answer />}</Loading>
    </LoadingSlot>,
  );
  expect(look()).toBe(true);
  wait(340);
  expect(look()).toBe(true);
  wait(20);
  expect(look()).toBe(false);
  expect(answer()).toBe(true);
});

// One navigation is one wait: the router's pending page shows the look from 300ms; the page arriving with its data still
// on the way goes on with that look, without a blank gap or a second quiet start, and its answer fades in as it lands.
it("goes on with the route's look in the page that replaces it", () => {
  const Pending = routerDefaults.defaultPendingComponent;
  const set = mount(
    <LoadingSlot>
      <Pending />
    </LoadingSlot>,
  );
  wait(500);
  set(
    <LoadingSlot>
      <Loading pending>{() => <Answer />}</Loading>
    </LoadingSlot>,
  );
  expect(look()).toBe(true);
  wait(50);
  expect(look()).toBe(true);
  set(
    <LoadingSlot>
      <Loading pending={false}>{() => <Answer />}</Loading>
    </LoadingSlot>,
  );
  expect(look()).toBe(false);
  expect(answer()).toBe(true);
});

// Two blocks side by side: A's fallback leaves for A's part as B starts reading in the same commit. A's part goes on with
// A's look; B, in a place of its own, keeps its own quiet first 300ms, so a quick answer to B never flashes the look.
it("hands a leaving look to its own place's view only", () => {
  const looks = (id: string) => document.querySelector(`#${id} [data-loading]`) !== null;
  const blocks = (a: ReactNode, b: ReactNode) => (
    <>
      <div id="a">
        <LoadingSlot>{a}</LoadingSlot>
      </div>
      <div id="b">
        <LoadingSlot>{b}</LoadingSlot>
      </div>
    </>
  );
  const set = mount(blocks(<LoadingState />, null));
  wait(350);
  set(blocks(<Loading pending>{() => <Answer />}</Loading>, <Loading pending>{() => <Answer />}</Loading>));
  expect(looks("a")).toBe(true);
  expect(looks("b")).toBe(false);
  wait(200);
  expect(looks("b")).toBe(false);
});

// A view's render function may call hooks (a settings page's facts read the format): they are not Loading's, so the
// answer arriving after the wait draws the view rather than failing on hooks Loading's first renders did not have.
it("draws an answer whose render function calls hooks", () => {
  const view = (pending: boolean) => <Loading pending={pending}>{() => <p id="answer">{useState("a")[0]}</p>}</Loading>;
  const set = mount(view(true));
  wait(100);
  set(view(false));
  expect(answer()).toBe(true);
});
