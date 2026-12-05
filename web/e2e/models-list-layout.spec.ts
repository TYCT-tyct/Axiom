import { expect, type Locator, type Page, test } from "@playwright/test";
import { apps } from "./apps.ts";
import { mockConsole } from "./console-api.ts";

// The models pages draw @axiom/ui's SegmentedControl and ActionButton, whose looks the console and the admin take from
// the AxApp board sheet. The website does not load that sheet, so each component must carry its own look: without it
// the sort and view controls fall apart into a column of plain words and the buttons into bare text, while every check
// of what they say still passes.
const models = `${apps[0].url}models`;
const transparent = "rgba(0, 0, 0, 0)";

async function expectSegmented(page: Page, name: string) {
  const group = page.getByRole("radiogroup", { name });
  await expect(group).toBeVisible();
  const tops = await group
    .locator("label")
    .evaluateAll((labels) => labels.map((label) => Math.round(label.getBoundingClientRect().top)));
  expect(tops.length).toBeGreaterThan(1);
  expect(new Set(tops).size, `${name}: the options stand side by side`).toBe(1);
  const track = await group.evaluate((element) => {
    const style = getComputedStyle(element);
    return { display: style.display, background: style.backgroundColor };
  });
  // in a flex row an inline grid is drawn as a block one
  expect(track.display, `${name}: the track`).toMatch(/^(inline-)?grid$/);
  expect(track.background, `${name}: the track's fill`).not.toBe(transparent);
}

async function expectButton(button: Locator, filled: boolean) {
  await expect(button).toBeVisible();
  const look = await button.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      display: style.display,
      height: element.getBoundingClientRect().height,
      background: style.backgroundColor,
    };
  });
  expect(look.display).toMatch(/^(inline-)?flex$/);
  expect(look.height).toBeGreaterThanOrEqual(32);
  if (filled) {
    expect(look.background).not.toBe(transparent);
  }
}

async function openList(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await mockConsole(page);
  await page.goto(models);
  await expect(page.getByRole("heading", { level: 1, name: "模型", exact: true })).toBeVisible();
}

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`the models list's sort and view controls are segmented tracks at ${width}px`, async ({ page }) => {
    await openList(page, width, height);
    await expectSegmented(page, "排序");
    // a phone shows the cards only, without the view switch
    if (width > 600) {
      await expectSegmented(page, "显示方式");
    }
  });
}

test("a model's page draws its actions as buttons", async ({ page }) => {
  await openList(page, 1440, 900);
  await page.locator('main a[href^="/models/"]').first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectButton(page.getByRole("button", { name: "加入对比" }), true);
  await expectButton(page.getByRole("link", { name: "获取 Key" }), true);
});
