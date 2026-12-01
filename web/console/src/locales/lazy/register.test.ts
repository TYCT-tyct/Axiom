import i18next from "i18next";
import { expect, it } from "vitest";
import { registerMessages } from "./register";

it("keeps a page's words that arrive before the app starts i18n, and adds them at init", async () => {
  registerMessages({ page: { title: "页" } }, { page: { title: "Page" } });
  await i18next.init({ lng: "en", defaultNS: "console", resources: { en: { console: {} }, zh: { console: {} } } });
  expect(i18next.t("page.title")).toBe("Page");
  await i18next.changeLanguage("zh");
  expect(i18next.t("page.title")).toBe("页");
});
