import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { applyBrand, brands } from "./brand.ts";
import { freeze } from "./design/stage.ts";
import { siteSuite } from "./site-scenes.ts";
import { suites } from "./suites.ts";

// The acceptance gate of docs/frontend.md「验收门槛」 as checks, for the console, the admin and the website: WCAG 2.2 AA in both
// colour schemes and both languages, and no page wider than the window from 360px to 2560px, with the worst realistic
// data on screen. A table may scroll sideways inside its own box, which the page's width does not show: the buttons
// and links of its rows must still be in view without scrolling it.

const schemes = ["light", "dark"] as const;
const languages = ["zh", "en"] as const;
const widths = [360, 768, 1280, 2560] as const;
// The widths the designs are drawn at (1440 wide, 820 tablet, 390 phone). Overflow depends on width and language, not on
// the colour scheme (axe above runs both), so these run in light, in the language the dark cases above leave out at
// that width or nearby: 1280 and 2560 are Chinese, 360 is English.
const layouts = [
  ...widths.map((width) => ({
    width,
    scheme: "dark" as const,
    language: width === 360 ? ("en" as const) : ("zh" as const),
    title: `${width}px`,
  })),
  ...(
    [
      [1440, "en"],
      [820, "en"],
      [390, "zh"],
      [390, "en"],
    ] as const
  ).map(([width, language]) => ({
    width,
    scheme: "light" as const,
    language,
    title: `${width}px (light, ${language})`,
  })),
];
const axeTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// A moment with its seconds or its zone is full: it belongs to a title, a drawer, a dialog, a receipt or an export. A
// page that is one record's own page (the console's call) writes it in full as a drawer does.
const fullMoment = /\d{1,2}:\d{2}:\d{2}|\d{1,2}:\d{2}\s*(?:GMT|UTC)/;
const recordPages = new Set(["console call"]);
// An amount is full when it has more digits than a page shows, cents or two significant digits under a tenth
// (format.ts `money`): the exact amount belongs to a title, a drawer, a dialog, a receipt or an export.
const fullAmount = /[¥$€£]\s?(?:[1-9][\d,]*\.\d{3}|0\.0*[1-9]\d\d)/;

// The texts of the page that match a full form (a moment or an amount), outside what a record's own view writes in full:
// a dialog or a drawer's detail pane (data-detail), and text only a screen reader gets (a chart's table, clipped away).
const fullTexts = (page: Page, full: RegExp) =>
  page.evaluate((source) => {
    const pattern = new RegExp(source);
    const inRecordView = (el: Element) => el.closest('dialog, [role="dialog"], [data-detail]') !== null;
    const onScreen = (el: Element) => {
      for (let up: Element | null = el; up; up = up.parentElement) {
        // A table ignores a width of 1px, so the clip is what hides it.
        if (getComputedStyle(up).clipPath !== "none") return false;
      }
      return el.checkVisibility();
    };
    const walker = document.createTreeWalker(document.querySelector("main") ?? document.body, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const holder = node.parentElement;
      if (holder && pattern.test(node.textContent ?? "") && !inRecordView(holder) && onScreen(holder)) {
        found.push(node.textContent?.trim() ?? "");
      }
    }
    return found;
  }, full.source);

// axe's time grows with the DOM. A table repeats one row component, and the usual fixtures cycle every row state within
// 11 rows (a disabled user, a free or failed call), so 12 rows cover every state the table can show. Scanning the whole
// 50-row admin calls list cost 4.5 s idle and 15 s under a 2x CPU load, and timed out at 30 s in CI (#624). The overflow
// checks below still lay out every row with the worst data. The gate asserts violations only, so axe need not build or
// return its passes and inapplicable results either.
const axeRows = 12;
const axe = (page: Page) =>
  new AxeBuilder({ page })
    .options({ resultTypes: ["violations"] })
    .withTags(axeTags)
    .exclude(`tbody tr:nth-child(n + ${axeRows + 1})`);

// Nothing here is shared: every check gets its own page, its own mocked API state (suite.prepare) and the one server
// Playwright starts for the whole run. In the default mode a single worker took the whole file by itself, 8.9 of the
// 9.1 minutes a full run took.
test.describe.configure({ mode: "parallel" });

// A scene is checked once its reads have answered and what they drew has faded in. A scene's open waits for its heading;
// a part that reads more (a tab's four lists) arrives later and fades in from opacity 0, and axe reading it mid-fade
// sees every word of it below 4.5:1. So the check waits for the network to go quiet first, then ends every animation.
// A page that keeps a request open never goes quiet; the wait gives up after 5 s and the check goes on as it is.
async function settle(page: Page) {
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
  await freeze(page);
}

async function setup(page: Page, scheme: (typeof schemes)[number], language: (typeof languages)[number]) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.addInitScript((value) => localStorage.setItem("axiom.language", value), language);
}

for (const suite of suites) {
  for (const scene of suite.scenes) {
    const name = `${suite.app} ${scene.name}`;
    for (const scheme of schemes) {
      for (const language of languages) {
        test(`${name} has no WCAG 2.2 AA violation (${scheme}, ${language})`, async ({ page }) => {
          await setup(page, scheme, language);
          await suite.prepare(page, scene);
          await page.setViewportSize({ width: 1280, height: 800 });
          await scene.open(page);
          // every animation plays, so the page is checked as it ends up, not mid-fade
          await settle(page);
          const result = await axe(page).analyze();
          expect(
            result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`),
          ).toEqual([]);
          // Pages write a moment short ("11-23 13:41", "8 分钟前") and an amount to the cent, and keep the full ones
          // (seconds, zone, nine decimals) for the title, the drawer and a single record's page (docs/frontend.md
          // 「列表里的时间」「列表里的金额」). Checked once per scene, on this page already open, rather than opening it
          // again.
          if (scheme === "light" && language === "zh" && suite !== siteSuite && !recordPages.has(name)) {
            expect(await fullTexts(page, fullMoment), "full moments on the page").toEqual([]);
            expect(await fullTexts(page, fullAmount), "full amounts on the page").toEqual([]);
          }
        });
      }
    }

    if (suite.brands.includes(scene.name)) {
      for (const [brand, color] of Object.entries(brands)) {
        for (const scheme of schemes) {
          test(`${name} has no contrast violation with the ${brand} brand colour (${scheme})`, async ({ page }) => {
            await setup(page, scheme, "en");
            await suite.prepare(page, scene);
            await page.setViewportSize({ width: 1280, height: 800 });
            await scene.open(page);
            await applyBrand(page, color);
            await settle(page);
            const result = await axe(page).withRules(["color-contrast"]).analyze();
            expect(result.violations.map((v) => v.nodes.map((n) => n.target.join(" ")).join(" | "))).toEqual([]);
          });
        }
      }
    }

    if (scene.name === "supplier-models" && suite.app === "admin") {
      // One of the tab's lists answers after the scene's heading: the check waits for it and finds the tab whole.
      test(`${name} is checked whole when one of its lists answers late`, async ({ page }) => {
        await setup(page, "light", "zh");
        await suite.prepare(page, scene);
        await page.route(/\/models\?.*pile=outdated/, async (route) => {
          await new Promise((done) => setTimeout(done, 1500));
          await route.fallback();
        });
        await page.setViewportSize({ width: 1280, height: 800 });
        await scene.open(page);
        await settle(page);
        expect(await page.locator("tbody tr").count()).toBeGreaterThan(0);
        expect(
          await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length),
        ).toBe(0);
        const result = await axe(page).analyze();
        expect(result.violations.map((v) => v.id)).toEqual([]);
      });
    }

    for (const { width, scheme, language, title } of layouts) {
      test(`${name} does not overflow the window at ${title} with the worst-case data`, async ({ page }) => {
        await setup(page, scheme, language);
        await suite.prepare(page, scene, "worst");
        await page.setViewportSize({ width, height: 900 });
        await scene.open(page);
        await settle(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        // A table too wide for its box scrolls inside it, so a control in a middle column may wait off screen until the
        // box is scrolled; a row's own buttons (a sticky actions cell) and every control of a box that cannot scroll
        // must be on screen (docs/frontend.md「表格与标识符」).
        const hidden = await page.evaluate(() =>
          [...document.querySelectorAll("table :is(a, button)")].flatMap((control) => {
            const box = control.getBoundingClientRect();
            const scroller = control.closest("table")?.parentElement;
            const frame = scroller?.getBoundingClientRect();
            const out = frame && box.width > 0 && (box.left < frame.left - 0.5 || box.right > frame.right + 0.5);
            // A row's buttons are the column under a sticky header (the actions column), whatever its own cell says, so a
            // cell that forgot to stick is caught.
            const cell = control.closest("td, th");
            const header =
              cell instanceof HTMLTableCellElement
                ? control.closest("table")?.querySelector("thead tr")?.children[cell.cellIndex]
                : undefined;
            const sticky = header !== undefined && getComputedStyle(header).position === "sticky";
            const scrolls = scroller !== null && scroller !== undefined && scroller.scrollWidth > scroller.clientWidth;
            return out && (sticky || !scrolls) ? [control.getAttribute("aria-label") ?? control.textContent] : [];
          }),
        );
        expect(hidden).toEqual([]);
        // A header keeps its own line at every width: a narrow numeric column must not break 「调用」 in two.
        const wrapped = await page.evaluate(() =>
          [...document.querySelectorAll("th")]
            .filter((th) => getComputedStyle(th).whiteSpace !== "nowrap")
            .map((th) => th.textContent),
        );
        expect(wrapped).toEqual([]);
        // The website has no sidebar: its first nav is the header's.
        if (width === 1280 && suite !== siteSuite) {
          // The sidebar's column reaches the end of the document, not only the end of the window. The console's sidebar
          // sticks below the bar, as tall as the window, while the document scrolls past it; the admin's column holds a
          // window-tall box of links.
          const sidebar = await page.evaluate(() => {
            const nav = [...document.querySelectorAll('nav[aria-label="主导航"]')].find((n) =>
              n.checkVisibility({ visibilityProperty: true }),
            );
            // A modal dialog scrolls its own body over a locked page; the column behind it is only viewport-tall.
            if (!nav || document.querySelector("dialog[open]")) {
              return null;
            }
            const aside = nav.closest("aside");
            const column = aside?.parentElement ?? nav;
            return {
              bottom: column.getBoundingClientRect().bottom + window.scrollY,
              page: document.documentElement.scrollHeight,
              sticky: aside && {
                position: getComputedStyle(aside).position,
                gap: Math.abs(aside.getBoundingClientRect().bottom - window.innerHeight),
              },
            };
          });
          if (sidebar) {
            expect(sidebar.bottom).toBeGreaterThanOrEqual(sidebar.page - 1);
          }
          if (sidebar?.sticky) {
            expect(sidebar.sticky.position).toBe("sticky");
            expect(sidebar.sticky.gap).toBeLessThanOrEqual(1);
          }
        }
      });
    }
  }
}
