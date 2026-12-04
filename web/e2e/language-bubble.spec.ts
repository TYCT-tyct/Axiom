import { expect, test } from "@playwright/test";
import { apps } from "./apps.ts";
import { mockConsole } from "./console-api.ts";

// A guest whose browser reads Chinese on a page kept in English is offered Chinese under the language button, on the
// home page (its own language engine) and on the other public pages (the bars' rewrite); the offer switches the page.
// Only a guest the server confirmed (the session read answers 401) is offered it, and only where the button shows.
test.use({ baseURL: apps[0].url, locale: "zh-CN" });

for (const path of ["/", "/models"]) {
  test(`the browser's language is offered on ${path} and switches the page`, async ({ page }) => {
    await mockConsole(page);
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.addInitScript(() => localStorage.setItem("axiom.language", "en"));
    await page.goto(path);
    const offer = page.getByRole("button", { name: "切换到简体中文" });
    await expect(offer).toBeVisible();
    await offer.click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  });

  test(`a session read that fails offers nothing on ${path}`, async ({ page }) => {
    await mockConsole(page);
    await page.route("**/api/console/v1/session", (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.addInitScript(() => localStorage.setItem("axiom.language", "en"));
    await page.goto(path);
    await page.waitForTimeout(1500);
    await expect(page.getByRole("button", { name: "切换到简体中文" })).toHaveCount(0);
  });
}

// A phone's bar keeps the language in its menu: no bubble is mounted there, and a press keeps nothing.
test("a phone's bar offers nothing and keeps nothing", async ({ page }) => {
  await mockConsole(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addInitScript(() => localStorage.setItem("axiom.language", "en"));
  await page.goto("/models");
  await page.waitForTimeout(1500);
  await page.mouse.click(180, 400);
  await expect(page.getByRole("button", { name: "切换到简体中文" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("axiom.languageBubble"))).toBeNull();
});
