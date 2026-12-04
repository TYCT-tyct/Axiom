// @vitest-environment jsdom

import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import { bubbleDelay, LanguageBubble } from "./language-bubble";

const switchLanguage = vi.hoisted(() => vi.fn());
vi.mock("@axiom/ui", async (load) => ({ ...(await load<typeof import("@axiom/ui")>()), switchLanguage }));

const seen = "axiom.languageBubble";
let host: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("axiom.language", "zh");
  startI18n("site", { en, zh });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  switchLanguage.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const browser = (...languages: string[]) => vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
const bubble = () => host.querySelector<HTMLElement>('[role="status"]');

async function mount(show = true) {
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18next}>
        <LanguageBubble show={show} />
      </I18nextProvider>,
    ),
  );
}
const wait = async (ms: number) => act(async () => vi.advanceTimersByTime(ms));

describe("the browser's language bubble", () => {
  it("offers the browser's language in that language 0.9s after the page opens", async () => {
    browser("en-GB", "zh-CN");
    await mount();
    await wait(bubbleDelay - 1);
    expect(bubble()).toBeNull();
    await wait(1);
    expect(bubble()?.getAttribute("lang")).toBe("en-US");
    expect(bubble()?.textContent).toBe("This page is also available in English.Switch to English");
  });

  it.each([
    {
      name: "the browser's first language the page offers is the page's",
      languages: ["fr", "zh-TW", "en"],
      show: true,
    },
    { name: "the browser has no language the page offers", languages: ["fr", "de"], show: true },
    { name: "the visitor is signed in, or not known yet", languages: ["en"], show: false },
  ])("says nothing when $name", async ({ languages, show }) => {
    browser(...languages);
    await mount(show);
    await wait(bubbleDelay * 2);
    expect(bubble()).toBeNull();
  });

  it("goes for good once dismissed by a press elsewhere", async () => {
    browser("en");
    await mount();
    await wait(bubbleDelay);
    await act(async () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await wait(200);
    expect(bubble()).toBeNull();
    expect(localStorage.getItem(seen)).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await mount();
    await wait(bubbleDelay * 2);
    expect(bubble()).toBeNull();
  });

  it("switches to the browser's language from the page's, and does not come back", async () => {
    browser("en");
    await mount();
    await wait(bubbleDelay);
    await act(async () => bubble()?.querySelector("button")?.click());
    expect(switchLanguage).toHaveBeenCalledWith("en", "zh");
    expect(localStorage.getItem(seen)).not.toBeNull();
  });

  it("still offers and closes when the browser keeps no site data", async () => {
    browser("en");
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    await mount();
    await wait(bubbleDelay);
    expect(bubble()).not.toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await wait(200);
    expect(bubble()).toBeNull();
  });
});
