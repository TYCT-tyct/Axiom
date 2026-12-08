// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { preloadShell, useShellForm } from "./shell-board";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const phoneCode = vi.hoisted(() => {
  const gate = { release: () => {}, asked: 0 };
  const arrived = new Promise<void>((resolve) => {
    gate.release = resolve;
  });
  return { gate, arrived };
});
vi.mock("@axiom/boards/AxApp/regions/Shell", () => ({ default: () => null }));
vi.mock("@axiom/boards/AxAppPhone/regions/Shell", async () => {
  phoneCode.gate.asked += 1;
  await phoneCode.arrived;
  return { default: () => null };
});

const window_ = { phone: false, listeners: new Set<() => void>() };
window.matchMedia = ((query: string) => ({
  matches: window_.phone && query.includes("max-width"),
  addEventListener: (_: string, listener: () => void) => window_.listeners.add(listener),
  removeEventListener: (_: string, listener: () => void) => window_.listeners.delete(listener),
})) as unknown as typeof window.matchMedia;

function Form() {
  return <p>{useShellForm()}</p>;
}

// The shell draws the form the window needs, asks for the other only when the window crosses the phone's width, and
// keeps the first on show until the other's code is here.
it("draws the form the window needs and changes to the other once its code has arrived", async () => {
  preloadShell();
  expect(phoneCode.gate.asked).toBe(0);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(<Form />));
  expect(container.textContent).toBe("wide");

  window_.phone = true;
  await act(async () => {
    for (const listener of window_.listeners) listener();
  });
  expect(phoneCode.gate.asked).toBe(1);
  expect(container.textContent).toBe("wide");

  await act(async () => phoneCode.gate.release());
  expect(container.textContent).toBe("phone");
  await act(async () => root.unmount());
  container.remove();
});
