// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../i18n";
import { LanguageSelect } from "./language-list";

const switchLanguage = vi.hoisted(() => vi.fn());
vi.mock("../language", async (load) => ({ ...(await load<typeof import("../language")>()), switchLanguage }));

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("axiom.language", "zh");
  startI18n("test", { zh: {}, en: {} });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root.render(<LanguageSelect />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  switchLanguage.mockReset();
  vi.unstubAllGlobals();
});

const trigger = () => host.querySelector("button") as HTMLButtonElement;
const options = () => [...host.querySelectorAll('[role="option"]')];

// The settings page's language (topbar design 「语言列表」): one select showing the language, which opens the same list
// as the account menu's and the guest's button.
it("shows the page's language and opens the searchable list on a press", () => {
  expect(trigger().textContent).toBe("简体中文");
  expect(options()).toEqual([]);
  act(() => trigger().click());
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(host.querySelector('input[role="combobox"]'));
  expect(options().map((o) => o.textContent)).toEqual(["简体中文", "English英语"]);
});

it("switches to the picked language from the page's and closes", () => {
  act(() => trigger().click());
  act(() => (options()[1] as HTMLElement).click());
  expect(switchLanguage).toHaveBeenCalledWith("en", "zh");
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
});

it("Escape closes the list and gives focus back to the select", () => {
  act(() => trigger().click());
  const input = host.querySelector("input") as HTMLInputElement;
  act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger());
});
