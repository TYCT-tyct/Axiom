import { expect, test } from "@playwright/test";
import { apps } from "./apps.ts";

// A guest whose browser reads Chinese on a page kept in English is offered Chinese under the language button, on the
// home page (its own language engine) and on the other public pages (the bars' rewrite); the offer switches the page.
test.use({ baseURL: apps[0].url, locale: "zh-CN" });

for (const path of ["/", "/models"]) {
  test(`the browser's language is offered on ${path} and switches the page`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.addInitScript(() => localStorage.setItem("axiom.language", "en"));
    await page.goto(path);
    const offer = page.getByRole("button", { name: "切换到简体中文" });
    await expect(offer).toBeVisible();
    await offer.click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  });
}
