// @vitest-environment jsdom

import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../../packages/ui/src/i18n";
import en from "../../locales/en";
import zh from "../../locales/zh";
import { filterDefaults, parseFilters } from "./filters";
import { TypeTabs } from "./list-bar";

let host: HTMLElement;
let root: Root;

// jsdom lays nothing out: every tab sits in its own 100px column of the row.
const place = (el: Element) => {
  const at = [...(el.parentElement?.children ?? [])].indexOf(el);
  return { left: at * 100, top: 0, width: 100, height: 36, right: at * 100 + 100, bottom: 36, x: at * 100, y: 0 };
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(36);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return place(this) as DOMRect;
  });
  localStorage.setItem("axiom.language", "zh");
  startI18n("site", { en, zh });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const filters = (tab: string) => ({ ...parseFilters(filterDefaults), tab }) as ReturnType<typeof parseFilters>;
const draw = (tab: string, onChange = vi.fn()) =>
  act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <TypeTabs entries={[]} filters={filters(tab)} onChange={onChange} />
      </I18nextProvider>,
    ),
  );
const block = () => host.querySelector<HTMLElement>("i[aria-hidden]");
const tabs = () => [...host.querySelectorAll<HTMLButtonElement>("button")];

it("draws the selected type as one block behind the tabs that slides to the next one", async () => {
  await draw("all");
  expect(block()?.style.transform).toBe("translate(0px)");
  expect(block()?.hasAttribute("data-slide")).toBe(false);
  expect(host.firstElementChild?.hasAttribute("data-selection")).toBe(true);
  await draw("image");
  const at = tabs().findIndex((tab) => tab.getAttribute("aria-pressed") === "true");
  expect(block()?.style.transform).toBe(`translate(${at * 100}px)`);
  expect(block()?.hasAttribute("data-slide")).toBe(true);
  expect(at).toBeGreaterThan(0);
});

it("asks for the type that is clicked and keeps aria-pressed on exactly the selected tab", async () => {
  const onChange = vi.fn();
  await draw("all", onChange);
  expect(tabs().filter((tab) => tab.getAttribute("aria-pressed") === "true")).toHaveLength(1);
  await act(async () => tabs()[2]?.click());
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ tab: "image" }));
});
