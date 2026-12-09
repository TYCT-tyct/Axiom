// @vitest-environment jsdom
import i18next from "i18next";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chooseLanguage, startLazyI18n } from "./i18n";
import { lastLanguageChange, switchLanguage } from "./language";
import en from "./locales/en";
import zh from "./locales/zh";
import { startLazyApp } from "./start";
import { readStored } from "./storage";

// The page rewrite (rewrite.ts) holds the switch until the test lets it go.
const rewriting = vi.hoisted(() => ({ held: Promise.resolve() }));
vi.mock("./rewrite", () => ({
  rewrite: async (change: () => Promise<unknown>) => {
    await rewriting.held;
    await change();
  },
}));

// A language's messages that arrive when the test lets them.
function gated<T>(value: T) {
  let release = () => {};
  const arrived = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { load: () => arrived.then(() => value), release };
}

const brand = () => i18next.t("brand", { ns: "common" });

beforeEach(() => {
  localStorage.setItem("axiom.language", "zh");
});
afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("starts on the language in use alone, and loads the other before it switches", async () => {
  const english = gated({ hello: "hello" });
  let asked = "";
  const sources = {
    zh: async () => {
      asked += "zh";
      return { hello: "你好" };
    },
    en: () => {
      asked += "en";
      return english.load();
    },
  };
  await startLazyI18n("app", sources);
  expect(asked).toBe("zh");
  expect(brand()).toBe(zh.brand);

  const switching = chooseLanguage("en");
  await Promise.resolve();
  expect(i18next.language).toBe("zh");
  expect(asked).toBe("zhen");

  english.release();
  await switching;
  expect(i18next.language).toBe("en");
  expect(brand()).toBe(en.brand);
  expect(i18next.getResource("en", "app", "hello")).toBe("hello");
  expect(localStorage.getItem("axiom.language")).toBe("en");
  expect(document.documentElement.lang).toBe("en-US");
});

it("keeps the later of two choices made while a language is loading", async () => {
  const english = gated({ hello: "hello" });
  await startLazyI18n("app", { zh: async () => ({ hello: "你好" }), en: english.load });
  const first = chooseLanguage("en");
  const second = chooseLanguage("zh");
  english.release();
  await Promise.all([first, second]);
  expect(i18next.language).toBe("zh");
  expect(document.documentElement.lang).toBe("zh-CN");
});

// The toast says the page changed and offers 5 seconds to undo: neither starts while the words are still on their way.
it("announces a switch only once the other language's words are in", async () => {
  const english = gated({ hello: "hello" });
  await startLazyI18n("app", { zh: async () => ({ hello: "你好" }), en: english.load });
  const before = lastLanguageChange();
  switchLanguage("en", "zh");
  await settle();
  expect(lastLanguageChange()).toBe(before);
  english.release();
  await vi.waitFor(() => expect(lastLanguageChange()).toMatchObject({ from: "zh", to: "en" }));
});

it("announces a switch only once the page is in the other language", async () => {
  await startLazyI18n("app", { zh: async () => ({ hello: "你好" }), en: async () => ({ hello: "hello" }) });
  const rewrite = gated(undefined);
  rewriting.held = rewrite.load();
  const before = lastLanguageChange();
  switchLanguage("en", "zh");
  await settle();
  expect(i18next.language).toBe("zh");
  expect(lastLanguageChange()).toBe(before);
  rewrite.release();
  await vi.waitFor(() => expect(lastLanguageChange()).not.toBe(before));
  expect(lastLanguageChange()).toMatchObject({ from: "zh", to: "en" });
  expect(i18next.language).toBe("en");
  rewriting.held = Promise.resolve();
});

// A failed load reloads the page (reloadOnce), which opens in the stored language: the choice is stored before loading.
it("keeps the choice before the other language's words arrive", async () => {
  const english = gated({ hello: "hello" });
  await startLazyI18n("app", { zh: async () => ({ hello: "你好" }), en: english.load });
  switchLanguage("en", "zh");
  expect(readStored("axiom.language")).toBe("en");
  english.release();
  await vi.waitFor(() => expect(i18next.language).toBe("en"));
});

it("stays in the language in use when it is chosen again while the other loads", async () => {
  const english = gated({ hello: "hello" });
  await startLazyI18n("app", { zh: async () => ({ hello: "你好" }), en: english.load });
  const before = lastLanguageChange();
  switchLanguage("en", "zh");
  switchLanguage("zh", "zh");
  english.release();
  await settle();
  await settle();
  expect(lastLanguageChange()).toBe(before);
  expect(i18next.language).toBe("zh");
});

// With no language's words, after the one reload or where the tab cannot remember it, the page says so in both languages
// and offers to try again, instead of staying blank.
it.each([
  ["the tab already reloaded once", () => sessionStorage.setItem("axiom.language-reload", "1")],
  [
    "the tab cannot remember a reload",
    () =>
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
        throw new Error("storage is off");
      }),
  ],
])("shows a way to try again when the words cannot be loaded and %s", async (_, given) => {
  document.body.innerHTML = '<div id="root"></div>';
  given();
  const gone = () => Promise.reject(new Error("the chunk is gone"));
  await startLazyApp("app", { zh: gone, en: gone }, createElement("p", null, "the app"));
  const root = document.getElementById("root") as HTMLElement;
  await vi.waitFor(() => expect(root.querySelector("button")?.textContent).toContain("Try again"));
  expect(root.textContent).not.toContain("the app");
});
