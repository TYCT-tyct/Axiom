// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { dropMailLink, keepMailLink, useMailLink } from "./mail-link";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let held = "";
function Probe() {
  held = useMailLink("/reset-password").token;
  return null;
}

it("replaces the token on each arrival, and forgets it when dropped", async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  await act(async () => keepMailLink("/reset-password", "token=first"));
  expect(held).toBe("first");
  // an arrival whose fragment holds no token replaces the one held
  await act(async () => keepMailLink("/reset-password", "token="));
  expect(held).toBe("");
  await act(async () => keepMailLink("/reset-password", "token=second"));
  expect(held).toBe("second");
  await act(async () => dropMailLink("/reset-password"));
  expect(held).toBe("");
  act(() => root.unmount());
});
