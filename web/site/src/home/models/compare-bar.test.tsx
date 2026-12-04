// @vitest-environment jsdom
import { motion } from "@axiom/ui";
import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../../packages/ui/src/i18n";
import en from "../../locales/en";
import zh from "../../locales/zh";
import { CompareBar } from "./compare-bar";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("axiom.language", "zh");
  startI18n("site", { en, zh });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const draw = (picked: string[]) =>
  act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <CompareBar picked={picked} nameOf={(id) => id.toUpperCase()} phone={false} />
      </I18nextProvider>,
    ),
  );
const bar = () => host.querySelector<HTMLElement>("section");

it("stays for its leave when the last pick goes, with the picks it showed, out of reach, then goes", async () => {
  await draw(["a/x", "b/y"]);
  expect(bar()?.hasAttribute("inert")).toBe(false);
  await draw([]);
  expect(bar()).not.toBeNull();
  expect(bar()?.hasAttribute("inert")).toBe(true);
  expect(bar()?.getAttribute("aria-hidden")).toBe("true");
  expect(bar()?.textContent).toContain("A/X");
  await act(async () => vi.advanceTimersByTime(motion.ms.hover));
  expect(bar()).toBeNull();
});

it("is whole again when a model is picked inside its leave", async () => {
  await draw(["a/x"]);
  await draw([]);
  await draw(["c/z"]);
  await act(async () => vi.advanceTimersByTime(motion.ms.hover * 2));
  expect(bar()?.hasAttribute("inert")).toBe(false);
  expect(bar()?.textContent).toContain("C/Z");
});

it("draws nothing while nothing has been picked", async () => {
  await draw([]);
  expect(bar()).toBeNull();
});
