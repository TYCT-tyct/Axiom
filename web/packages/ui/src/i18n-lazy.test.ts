// @vitest-environment jsdom
import i18next from "i18next";
import { beforeEach, expect, it } from "vitest";
import { chooseLanguage, startLazyI18n } from "./i18n";
import en from "./locales/en";
import zh from "./locales/zh";

// A language's messages that arrive when the test lets them.
function gated<T>(value: T) {
  let release = () => {};
  const arrived = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { load: () => arrived.then(() => value), release, loads: 0 };
}

const brand = () => i18next.t("brand", { ns: "common" });

beforeEach(() => {
  localStorage.setItem("axiom.language", "zh");
});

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
