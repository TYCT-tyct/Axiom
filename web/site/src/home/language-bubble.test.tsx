// @vitest-environment jsdom

import i18next from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startI18n } from "../../../packages/ui/src/i18n";
import en from "../locales/en";
import zh from "../locales/zh";
import { bubbleDelay, HomeLanguageBubble, LanguageBubble } from "./language-bubble";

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
// the polite live region, mounted empty from the start; the bubble's switch, there only while it is offered
const region = () => host.querySelector<HTMLElement>('[role="status"]');
const bubble = () => host.querySelector<HTMLButtonElement>("button");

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
const pressElsewhere = async () =>
  act(async () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));

describe("the browser's language bubble", () => {
  it("fills a polite region mounted empty with the offer, in the browser's language, 0.9s after the page opens", async () => {
    browser("en-GB", "zh-CN");
    await mount();
    expect(region()?.textContent).toBe("");
    await wait(bubbleDelay - 1);
    expect(region()?.textContent).toBe("");
    expect(bubble()).toBeNull();
    await wait(1);
    expect(region()?.textContent).toBe("This page is also available in English.");
    expect(region()?.closest("[lang]")?.getAttribute("lang")).toBe("en-US");
    expect(bubble()?.textContent).toBe("Switch to English");
    // in the page's tab order, not taken out of it
    expect(bubble()?.tabIndex).toBe(0);
    expect(bubble()?.closest("[inert]")).toBeNull();
  });

  it.each([
    {
      name: "the browser's first language the page offers is the page's",
      languages: ["fr", "zh-TW", "en"],
      show: true,
    },
    { name: "the browser has no language the page offers", languages: ["fr", "de"], show: true },
    {
      name: "the visitor is not a confirmed guest, or the bubble is not where it is shown",
      languages: ["en"],
      show: false,
    },
  ])("says nothing, and a press keeps nothing, when $name", async ({ languages, show }) => {
    browser(...languages);
    await mount(show);
    await wait(bubbleDelay * 2);
    await pressElsewhere();
    expect(bubble()).toBeNull();
    expect(region()?.textContent ?? "").toBe("");
    expect(localStorage.getItem(seen)).toBeNull();
  });

  it.each([
    { name: "a press elsewhere", dismiss: pressElsewhere },
    {
      name: "Escape",
      dismiss: async () => act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))),
    },
  ])("goes for good once dismissed by $name", async ({ dismiss }) => {
    browser("en");
    await mount();
    await wait(bubbleDelay);
    await dismiss();
    await wait(200);
    expect(bubble()).toBeNull();
    expect(region()?.textContent).toBe("");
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
    await act(async () => bubble()?.click());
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

describe("the home page's bubble", () => {
  // the board's bar with its language button, as wide as the button the layout draws (0 when it keeps it in the menu)
  function frame(width: number) {
    const page = document.body.appendChild(document.createElement("div"));
    const bar = page.appendChild(document.createElement("header"));
    bar.className = "bar";
    const button = bar.appendChild(document.createElement("button"));
    button.className = "lang";
    bar.getBoundingClientRect = () => new DOMRect(0, 0, 1440, 64);
    button.getBoundingClientRect = () => new DOMRect(1200, 14, width, 36);
    return page;
  }

  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });

  it.each([
    { name: "hangs under the bar's language button, and switches through the page's engine", width: 80, guest: true },
    { name: "has no button to stand under in the narrow layout, and keeps nothing", width: 0, guest: true },
    { name: "is not offered until the server has said the visitor is a guest", width: 80, guest: false },
  ])("$name", async ({ width, guest }) => {
    browser("en");
    const page = frame(width);
    const onSwitch = vi.fn();
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18next}>
          <HomeLanguageBubble root={{ current: page }} guest={guest} onSwitch={onSwitch} />
        </I18nextProvider>,
      ),
    );
    await wait(bubbleDelay);
    const offer = page.querySelector<HTMLButtonElement>(".bar button:not(.lang)");
    expect(offer !== null).toBe(width > 0 && guest);
    if (offer) {
      expect(page.querySelector<HTMLElement>('.bar [role="status"]')?.textContent).toBe(
        "This page is also available in English.",
      );
      expect((offer.closest("span") as HTMLElement).style.getPropertyValue("--left")).toBe("1200px");
      await act(async () => offer.click());
      expect(onSwitch).toHaveBeenCalledWith("en", "zh");
      expect(switchLanguage).not.toHaveBeenCalled();
    } else {
      await pressElsewhere();
      expect(localStorage.getItem(seen)).toBeNull();
    }
    act(() => root.unmount());
    root = createRoot(host);
    page.remove();
  });
});
