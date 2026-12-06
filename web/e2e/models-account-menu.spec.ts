import { expect, test } from "@playwright/test";
import { apps } from "./apps.ts";
import { mockConsole, signedInAs } from "./console-api.ts";

// The avatar's menu on the models pages opens as a panel of its own: the website does not load the AxApp board sheet that
// draws the popover panel in the console, so @axiom/ui's Popover must carry the panel's look itself. Without it the rows
// sit bare on the page, under the content that follows the bar, while every check of what they say still passes.
const transparent = "rgba(0, 0, 0, 0)";

for (const path of ["models", "models/lines", "rankings/models"]) {
  test(`the avatar menu on /${path} is a panel above the page`, async ({ page }) => {
    const state = await mockConsole(page);
    signedInAs(state, "mfa");
    await page.goto(`${apps[0].url}${path}`);
    await page.getByRole("button", { name: "我的账号" }).click();
    const panel = page.getByRole("dialog", { name: "我的账号" });
    await expect(panel).toBeVisible();
    const look = await panel.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, shadow: style.boxShadow, z: style.zIndex };
    });
    expect(look.background, "the panel's fill").not.toBe(transparent);
    expect(look.shadow, "the panel's edge").not.toBe("none");
    expect(Number(look.z), "the panel is above the content").toBeGreaterThan(0);
    // its own console entry is the one that answers a click there, not the page behind it
    const entry = panel.getByRole("link", { name: "控制台" });
    const box = (await entry.boundingBox()) as { x: number; y: number; width: number; height: number };
    const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("a")?.getAttribute("href"), {
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    expect(top).toBe("/console/");
  });
}
