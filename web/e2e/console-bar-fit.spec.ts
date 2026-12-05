import { expect, type Page, test } from "@playwright/test";
import { mockConsole, signedInAs } from "./console-api.ts";

// The console's bar holds the site's mark and the path, the search, and the site's menus, the balance, the bell, help
// and the account. Whatever the window's width and the language, nothing in it lies over anything else: the bar's
// columns once let the right-hand group, wider in English, spill left over the search and its key hint.
const widths = [360, 390, 768, 819, 820, 900, 1024, 1100, 1101, 1180, 1280, 1440, 1920, 2560];
// a balance as long as an account's gets: seven digits and the six decimals the bar shows
const longBalance = { amount: "1234567891234000", currency: "USD" };

type Box = { name: string; left: number; right: number; top: number; bottom: number };

// The bar's pieces that take room: the search, each visible child of the groups beside it, and the search's own parts.
function barBoxes(page: Page) {
  return page.evaluate(() => {
    const boxOf = (element: Element): Box | null => {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || getComputedStyle(element).visibility === "hidden") {
        return null;
      }
      const words = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 24);
      const name = `${element.tagName.toLowerCase()} "${words}"`;
      return { name, left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    };
    const shown = (elements: Element[]) => elements.map(boxOf).filter((box): box is Box => box !== null);
    const groups = Array.from(document.querySelector("header")?.children ?? []);
    const search = groups.find((group) => group.tagName === "BUTTON");
    return {
      pieces: shown(groups.flatMap((group) => (group === search ? [group] : Array.from(group.children)))),
      search: shown(Array.from(search?.children ?? [])),
      width: document.documentElement.clientWidth,
    };
  });
}

const overlaps = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

function overlapping(boxes: Box[]) {
  return boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter((b) => overlaps(a, b))
      .map((b) => `${a.name} over ${b.name}`),
  );
}

for (const language of ["zh", "en"]) {
  test(`the console's bar fits from 360 to 2560 px in ${language}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("axiom.language", value), language);
    const state = await mockConsole(page);
    signedInAs(state);
    state.balance = { ...state.balance, balance: longBalance, available: longBalance };
    await page.setViewportSize({ width: 2560, height: 900 });
    await page.goto("/console/");
    await expect(page.locator("header button").filter({ hasText: /1,234,567/ })).toBeVisible();
    const found: string[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      // two frames: the bar's container queries and the menus' measuring settle on the new width
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const { pieces, search, width: shown } = await barBoxes(page);
      const outside = pieces.filter((box) => box.left < -0.5 || box.right > shown + 0.5);
      const problems = [...overlapping(pieces), ...overlapping(search), ...outside.map((box) => `${box.name} off`)];
      found.push(...problems.map((problem) => `${width}px: ${problem}`));
    }
    expect(found).toEqual([]);
  });
}
