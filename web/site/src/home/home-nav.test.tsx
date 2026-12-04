// @vitest-environment jsdom
import i18next from "i18next";
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import { useHomeNav } from "./home-nav";

vi.mock("@axiom/api", async (load) => ({
  ...(await load<typeof import("@axiom/api")>()),
  consoleApi: { GET: vi.fn(async () => ({ data: { data: [] }, response: new Response() })), POST: vi.fn() },
}));

// The board's controls as the home page's regions draw them: the bar's search and triggers, the island's triggers, and
// the phone sheet's folding group.
let seen: ReturnType<typeof useHomeNav> | undefined;
function Frame() {
  const root = useRef<HTMLDivElement>(null);
  const nav = useHomeNav(root);
  seen = nav;
  return (
    <div ref={root}>
      <div className="ho">
        <div className="bar">
          <button type="button" data-hn="sp" aria-label="search" />
          <button type="button" data-nav-group="models" aria-label="models" />
        </div>
        <span className="isl">
          <button type="button" data-nav-group="rankings" aria-label="rankings" />
        </span>
        <button type="button" data-fold="models" aria-label="fold" />
      </div>
      {nav.element}
    </div>
  );
}

let host: HTMLElement;
let root: Root;

beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
    close(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  });
});

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.setItem("axiom.language", "en");
  startI18n("site", { en, zh });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <Frame />
      </I18nextProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const press = async (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)?.click());

it("places the menu panel in the page, and keeps the island open while its menu is", async () => {
  expect(host.querySelector(".ho > [data-nav-panel]")).not.toBeNull();
  await press('.bar [data-nav-group="models"]');
  expect(seen?.heldIsland).toBe(false);
  await press('.isl [data-nav-group="rankings"]');
  expect(seen?.heldIsland).toBe(true);
  expect([...host.querySelectorAll("[data-nav-panel] a")].map((a) => a.textContent)).toEqual([
    "Model rankings",
    "Speed rankings",
    "Evaluations",
  ]);
});

it("folds a group of the phone's sheet open in place, and shut again", async () => {
  await press("[data-fold=models]");
  expect(seen?.values).toMatchObject({ foldModels: "on", foldModelsOpen: true, foldRankings: "" });
  await press("[data-fold=models]");
  expect(seen?.values).toMatchObject({ foldModels: "", foldModelsOpen: false });
});

it("opens the search from the board's search control", async () => {
  await press("[data-hn=sp]");
  expect(document.querySelector<HTMLDialogElement>('dialog[aria-label="Search"]')?.open).toBe(true);
});
