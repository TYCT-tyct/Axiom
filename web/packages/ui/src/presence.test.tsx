// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePresence } from "./presence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function View({ open }: { open: boolean }) {
  const { mounted, leaving } = usePresence(open, 120);
  return createElement("i", { "data-state": `${mounted}/${leaving}` });
}

it("keeps what closed for its leave, then drops it; opened again inside the wait it stays", () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const state = () => host.firstElementChild?.getAttribute("data-state");
  const show = (open: boolean) => act(() => root.render(createElement(View, { open })));
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  show(true);
  expect(state()).toBe("true/false");
  show(false);
  expect(state()).toBe("true/true");
  wait(119);
  expect(state()).toBe("true/true");
  wait(1);
  expect(state()).toBe("false/false");

  show(true);
  show(false);
  wait(60);
  show(true);
  wait(500);
  expect(state()).toBe("true/false");
  act(() => root.unmount());
  host.remove();
});
