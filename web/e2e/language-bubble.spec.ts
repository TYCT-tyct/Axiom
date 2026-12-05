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

// The home page reads the session for the bubble alone: only when the 0.9s are up, once, and only where its language
// button is shown. The home page's phone bar shows the globe too, where the bubble spans the bar inside the window; a
// layout whose language control is not displayed reads nothing.
for (const { width, hidden, reads } of [
  { width: 360, hidden: false, reads: 1 },
  { width: 360, hidden: true, reads: 0 },
  { width: 1440, hidden: false, reads: 1 },
]) {
  test(`the home page reads the session ${reads} time(s) at ${width}px${hidden ? " with no language button shown" : ""}`, async ({
    page,
  }) => {
    await mockConsole(page);
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((hide) => {
      localStorage.setItem("axiom.language", "en");
      if (!hide) return;
      new MutationObserver(() => {
        const button = document.querySelector<HTMLElement>(".bar .lang");
        if (button) button.style.display = "none";
      }).observe(document, { subtree: true, childList: true });
    }, hidden);
    const asked: number[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/console/v1/session") asked.push(Date.now());
    });
    const start = Date.now();
    await page.goto("/");
    await page.waitForTimeout(2500);
    expect(asked).toHaveLength(reads);
    for (const at of asked) expect(at - start).toBeGreaterThanOrEqual(900);
    if (reads) {
      const box = await page.getByRole("button", { name: "切换到简体中文" }).boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= width).toBe(true);
    }
  });
}
