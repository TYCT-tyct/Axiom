import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import { build, preview } from "vite";
import { boardEngines, boardNames } from "../packages/boards/catalog.ts";
import { type Region, regions } from "../packages/boards/regions.ts";
import { readBoard } from "../packages/boards/source.ts";
import { collectErrors } from "./collect-errors.ts";
import { openBoard } from "./design/board.ts";
import { compare, comparePart } from "./design/compare.ts";
import { fontsLoaded } from "./design/fonts.ts";
import { partProofScript, renderPart } from "./design/part-proof.ts";
import type { Ruling } from "./design/rulings.ts";
import { rulings } from "./design/rulings.ts";
import { boardObserversReady, type Stage, stagePaused } from "./design/stage.ts";

const root = join(import.meta.dirname, "../packages/boards");
const design = process.env.AXIOM_DESIGN_DIR;
const referenceRoot = design
  ? existsSync(join(design, "project"))
    ? join(design, "project")
    : design
  : join(root, "inputs");
const test = base.extend<object, { boardsURL: { url: string; rendered: string } }>({
  boardsURL: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture argument.
    async ({}, use) => {
      // The production build cache restores only site, console and admin. Build this isolated demo from this tree.
      const outDir = mkdtempSync(join(tmpdir(), "axiom-boards-demo-"));
      const proof = mkdtempSync(join(root, "rendered-proof-"));
      // A pure region plus its demo data, inside the existing shell. The controller supplies only shell values;
      // none of its refs, draw methods or lifecycle hooks may fill in missing region content.
      writeFileSync(
        join(proof, "index.html"),
        '<!doctype html><html lang="zh-CN"><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>',
      );
      writeFileSync(
        join(proof, "main.tsx"),
        `
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "@axiom/ui/tokens.css";
import { slices } from "../src/demo.ts";
import styles from "../demo/main.module.css";
document.body.classList.add(styles.root);
document.documentElement.style.colorScheme = "normal"; // as the demo's entry: the motion tokens, not the apps' scheme
const query = new URLSearchParams(location.search);
const scene = slices[query.get("board")];
const name = query.get("region");
if (query.has("part")) {
${partProofScript}
} else {
await import("../src/demo-fonts.css");
const [Source, Shell, Slice, shellData, data, shellZH, zh] = await Promise.all([
  scene.logic(), scene.Shell(), scene[name](), scene.ShellData(), scene[name + "Data"](), scene.ShellZH(), scene[name + "ZH"](), scene.sheet?.()
]);
class Model extends Source { setState(patch) { Object.assign(this.state, patch); } }
const model = new Model({theme: query.get("theme") === "dark" ? "深色" : "浅色"});
model.go(query.get("page"));
await Promise.all(["Axiom Sans", "Axiom CJK", "Axiom Mono"].map(font => document.fonts.load('400 16px "' + font + '"')));
const host = document.getElementById("root");
const root = createRoot(host);
const props = data(key => zh[key]);
if (query.has("values")) Object.assign(props.values, JSON.parse(query.get("values")));
flushSync(() => root.render(createElement(Shell,
  {...shellData(key => shellZH[key]), values: model.renderVals()},
  createElement(Slice, props)
)));
host.dataset.proofReady = "";
}
`,
      );
      try {
        await build({
          root,
          logLevel: "error",
          build: {
            outDir,
            rollupOptions: {
              input: [join(root, "index.html"), join(proof, "index.html")],
            },
          },
        });
      } finally {
        rmSync(proof, { recursive: true, force: true });
      }
      const server = await preview({ root, build: { outDir }, preview: { port: 0, strictPort: true } });
      const address = server.httpServer.address();
      if (!address || typeof address === "string") throw new Error("no demo server port");
      try {
        const url = `http://localhost:${address.port}`;
        await use({ url, rendered: `${url}/${proof.slice(root.length + 1)}/index.html` });
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.httpServer.close((error) => (error ? reject(error) : resolve())),
        );
        rmSync(outDir, { recursive: true, force: true });
      }
    },
    // the demo build of the whole boards takes more than the default 30 s fixture time on a loaded runner (#819's run)
    { scope: "worker", timeout: 240_000 },
  ],
});
const originalCases = [
  { name: "Login", engines: ["ocean-orig", "login-ui"], selector: ".lg-form .lg-step", prop: "mode" },
  { name: "AxApp", engines: [], selector: ".p-ov", prop: "theme" },
];
const cases = [
  ...originalCases.map((board) => ({ ...board, region: false, canvas: false })),
  ...boardNames
    .filter((name) => !originalCases.some((board) => board.name === name))
    .map((name) => ({
      name,
      engines: boardEngines(name, readBoard(join(root, "inputs", `${name}.dc.html`))),
      selector: originalCases.find((board) => name.startsWith(board.name))?.selector ?? ".board",
      prop: name.startsWith("Site") ? "system" : name.startsWith("Login") ? "mode" : "theme",
      region: false,
      canvas: /<canvas[\s>]/.test(readBoard(join(root, "inputs", `${name}.dc.html`))),
    })),
  ...["AxApp", "AxAppPhone"].map((name) => ({
    name,
    engines: [],
    selector: ".p-ov",
    prop: "theme",
    region: true,
    canvas: false,
  })),
];

async function extraInteractions(page: Page, name: string) {
  if (name.startsWith("Site")) {
    await page.locator(".ho header .lang").dispatchEvent("click");
    await page.clock.runFor(1000);
    await expect(page.locator(".lp")).toHaveAttribute("data-open", "");
    await page.locator(".lp-x").dispatchEvent("click");
    await page.locator(".ho header .theme").dispatchEvent("click");
    await page.locator(".ho [data-go]").first().dispatchEvent("click");
    await page.clock.runFor(5000);
    await expect(page.locator(".lg [data-act='continue']")).toBeVisible();
  } else if (name.startsWith("AxApp")) {
    await page.locator(".gbar .gsr,.gbar .gsi").first().dispatchEvent("click");
    await expect(page.locator(".kpn")).toBeVisible();
  } else {
    const selectors: Record<string, string> = { Models: ".tab" };
    const family = Object.keys(selectors).find((family) => name.startsWith(family));
    if (family)
      await page
        .locator(selectors[family] as string)
        .nth(1)
        .dispatchEvent("click");
  }
  await page.clock.runFor(1000);
}
// A menu opens over the page the board's rulings were written for, so they hold under it too.
async function regionMenus(page: Page, reference: Page, name: string, suffix: string, scene: Ruling[], info: TestInfo) {
  // The account menu is the live AccountMenu (@axiom/ui) the page puts in the region's menu slot, which the demo fills
  // with the drawing's words only: it is exercised where it runs (e2e/console.spec.ts).
  const menuSlotted = regions.some((region) => region.board === name && region.name === "Shell" && region.slots?.menu);
  for (const selector of [".gbal", ".gav", ".ghlp"]) {
    if (!(await page.locator(selector).count()) || (selector === ".gav" && menuSlotted)) continue;
    await page.locator(selector).first().dispatchEvent("click");
    await reference.locator(selector).first().dispatchEvent("click");
    await page.clock.runFor(500);
    await reference.clock.runFor(500);
    await expect(page.locator(".pm.open").first()).toBeVisible();
    await expect(reference.locator(".pm.open").first()).toBeVisible();
    const menu = await compare(reference, page, scene, `${name}-regions-${selector.slice(1)}-${suffix}`, info);
    expect.soft(menu.error, `see ${menu.diff ?? menu.page}`).toBeUndefined();
  }
}

// What the named regions of a board leave out, hidden on the reference. Only theirs: another region of the same board,
// such as the admin's shell, roots at the same elements and leaves out other things.
function omitted(board: string, names: string[]) {
  return regions
    .filter((region) => region.board === board && names.includes(region.name))
    .flatMap((region) =>
      region.roots.flatMap((root) =>
        (region.omit ?? []).map((selector) => `${root} ${selector}{display:none!important}`),
      ),
    )
    .join("\n");
}

async function loginInteractions(page: Page) {
  await page.locator("#lg-id").fill("reader@example.com");
  await page.locator('[data-act="consent"]').check();
  await page.locator('[data-act="continue"]').click();
  await page.clock.runFor(2000);
  await expect(page.locator('[data-step="code"]')).toBeVisible();
  for (let i = 0; i < 6; i++) await page.locator(`[data-act="digit"][data-i="${i}"]`).fill(String(i + 1));
  await page.clock.runFor(3000);
  await expect(page.locator('[data-step="key"]')).toBeVisible();
}

async function boardInteractions(page: Page, name: string) {
  if (name.startsWith("Login")) await loginInteractions(page);
  else if (name === "AxApp") {
    await page.locator(".app2").dispatchEvent("mouseover", { bubbles: true });
    await page.keyboard.press("Control+k");
    await expect(page.locator(".kpn")).toBeVisible();
    await page.clock.runFor(500);
    await expect(page.locator(".kin input")).toBeFocused();
    await page.keyboard.press("Escape");
    await page.clock.runFor(500);
    await expect(page.locator(".kpn")).toBeHidden();
  } else await extraInteractions(page, name);
}

test.use({ timezoneId: "Asia/Shanghai" });

type Render = NonNullable<Region["render"]>;

// A fragment has a different surrounding DOM in the artboard and in its host page. Compare the retained styles
// independently of where the consumer places the fragment or what it puts in the fragment's slots.
async function checkFragment(page: Page, reference: Page, fragment: NonNullable<Render["fragment"]>) {
  await page.locator("dialog").evaluateAll((dialogs) => {
    for (const dialog of dialogs) (dialog as HTMLDialogElement).show();
  });
  for (const [selector, properties] of Object.entries(fragment.styles)) {
    await expect(page.locator(selector)).toBeVisible();
    await expect(reference.locator(selector)).toBeVisible();
    const read = (page: Page) =>
      page.locator(selector).evaluate((element, properties) => {
        const style = getComputedStyle(element);
        return Object.fromEntries(properties.map((name) => [name, style.getPropertyValue(name)]));
      }, properties);
    expect(await read(page), selector).toEqual(await read(reference));
  }
}

// Both artboards and generated shells keep their authored width; the other viewport tests clipping, not a redraw.
for (const region of regions) {
  const { render, page: pageName } = region;
  if (!render || (!render.fragment && !region.roots.includes(`.p-${pageName}`))) continue;
  if (!pageName) throw new Error(`${region.board}/${region.name}: a rendered proof needs a host page`);
  const selector = render.fragment ? Object.keys(render.fragment.styles)[0] : `.p-${pageName}`;
  if (!selector) throw new Error(`${region.board}/${region.name}: a fragment proof needs styled elements`);
  for (const width of [1440, 390])
    for (const colorScheme of ["light", "dark"] as const) {
      const proof = render.fragment ? "fragment styles" : "artboard diff";
      test(`${region.board} ${region.name} rendered ${width} ${colorScheme}: ${proof}`, async ({
        browser,
        page,
        boardsURL,
      }, info) => {
        const view: Stage = {
          viewport: { width, height: 900 },
          colorScheme,
          timezoneId: "Asia/Shanghai",
          time: new Date("2026-10-24T04:00:00Z"),
        };
        const errors = collectErrors(page);
        await page.addInitScript(() => {
          document.addEventListener("securitypolicyviolation", (event) =>
            console.error(`CSP ${event.violatedDirective}: ${event.blockedURI}`),
          );
        });
        await page.setViewportSize(view.viewport);
        await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
        await stagePaused(page, view);
        const query = new URLSearchParams({
          board: region.board,
          region: region.name,
          page: pageName,
          theme: colorScheme,
        });
        if (render.fragment?.values) query.set("values", JSON.stringify(render.fragment.values));
        await page.goto(`${boardsURL.rendered}?${query}`);
        expect(await page.evaluate(() => document.compatMode)).toBe("CSS1Compat");
        // A module's load event precedes its awaited font loads and first React render.
        await page.locator("#root[data-proof-ready]").waitFor({ state: "attached" });
        expect(await page.locator(selector).count(), selector).toBe(1);
        await moveFrameOverlays(page);
        const reference = await openBoard(
          browser,
          {
            file: `${region.board}.dc.html`,
            engines: [],
            props: { ...render.props, theme: colorScheme === "dark" ? "深色" : "浅色" },
            actions: render.actions,
          },
          referenceRoot,
          view,
        );
        try {
          if (!render.fragment) {
            const captureWidth = render.viewport?.width ?? 1440;
            await expect(page.locator(".fr")).toHaveJSProperty("clientWidth", captureWidth);
            await expect(reference.page.locator(".fr")).toHaveJSProperty("clientWidth", captureWidth);
          }
          await fontsLoaded(reference.page, reference.fonts);
          await page.evaluate(() => document.fonts.ready.then(() => {}));
          await Promise.all([boardObserversReady(page), boardObserversReady(reference.page)]);
          await Promise.all([page.clock.runFor(5000), reference.page.clock.runFor(5000)]);
          if (render.fragment) {
            await checkFragment(page, reference.page, render.fragment);
          } else {
            const key = `rendered-${region.board}-${region.name}-${width}-${colorScheme}`;
            await checkPage(page, reference.page, region, key, info);
          }
          expect(errors).toEqual([]);
        } finally {
          await reference.close();
        }
      });
    }
}

async function moveFrameOverlays(page: Page) {
  // The product mounts these overlays in the frame, outside the scrolling page.
  await page.evaluate(() => {
    const frame = document.querySelector(".fr") as Element;
    for (const overlay of document.querySelectorAll(".lgsheet, .nkscrim, .nkdlg")) frame.append(overlay);
  });
}

async function checkPage(page: Page, reference: Page, region: Region, key: string, info: TestInfo) {
  // The region and the shell it is drawn in leave out what their manifests omit (a card the page composes itself).
  await reference.addStyleTag({ content: omitted(region.board, ["Shell", region.name]) });
  // A named slot holds the page's own content (the bill's tabs are the console's), which the page's own scenes compare;
  // the proof is of the region around it, so a slot drawn on both sides is left out of both. The demo fills a slot with
  // the drawing's words only, but what is around a slot follows its content: its size (the preferences' segmented
  // controls are taller than their words) and the rules that look into it (a row holding only a switch lies flat on a
  // phone). So the page's slot takes the board's content, without its inline styles (the CSP forbids them), in the
  // board's box. The board draws every page at once, so a slot is taken within the region's roots.
  const slots: Ruling[] = [];
  for (const [name, slot] of Object.entries(region.slots ?? {})) {
    if (name === "children") continue;
    const selector = `:is(${region.roots.join(",")}) :is(${slot})`;
    const drawn = await reference.locator(selector).evaluateAll((elements) =>
      elements.map((element) => {
        const { width, height } = element.getBoundingClientRect();
        const copy = element.cloneNode(true) as Element;
        for (const styled of copy.querySelectorAll("[style]")) styled.removeAttribute("style");
        return { width, height, html: copy.innerHTML };
      }),
    );
    if (drawn.length && (await page.locator(selector).count())) {
      await page.locator(selector).evaluateAll((elements, drawn) => {
        for (const [i, { width, height, html }] of drawn.entries()) {
          const element = elements[i] as HTMLElement | undefined;
          if (!element) continue;
          const content = document.createElement("template");
          content.innerHTML = html;
          element.replaceChildren(content.content);
          Object.assign(element.style, {
            boxSizing: "border-box",
            flex: "none",
            width: `${width}px`,
            height: `${height}px`,
            overflow: "hidden",
          });
        }
      }, drawn);
      slots.push({
        scene: key,
        basis: `the ${name} slot is the page's content`,
        board: { selector },
        page: { selector },
      });
    }
  }
  const result = await compare(reference, page, slots, key, info);
  expect(result.error, `see ${result.diff ?? result.page}`).toBeUndefined();
}

// Keep the board's layout around the cut. Its rules stop at the cut boundary so only generated CSS can draw the part.
const parts = new Set([
  "AdminPrimaryButton",
  "AdminSecondaryButton",
  "AdminDangerButton",
  "AdminLinkButton",
  "AdminCheckbox",
  "AdminCodeBlock",
  "AdminCopyButton",
  "AdminCopiedButton",
  "AdminElapsedTrack",
  "PartDialog",
  "PartTextField",
  "PartTextAreaField",
  "PartFilterBar",
  "PartLoadMore",
  "PartListEnd",
  "PartSortableHeader",
  "PartLoading",
  "PartEmpty",
  "PartError",
  "PartNoPermission",
]);

for (const region of regions.filter((entry) => parts.has(entry.name))) {
  for (const colorScheme of ["light", "dark"] as const) {
    const viewport = region.render?.viewport as { width: number; height: number };
    test(`${region.board} ${region.name} ${viewport.width} ${colorScheme}: part diff`, async ({
      browser,
      page,
      boardsURL,
    }, info) => {
      const view: Stage = {
        viewport,
        colorScheme,
        timezoneId: "Asia/Shanghai",
        time: new Date("2026-10-24T04:00:00Z"),
      };
      const reference = await openBoard(
        browser,
        {
          file: `${region.board}.dc.html`,
          engines: [],
          preloadFonts: false,
          actions: region.render?.actions,
          props: { ...region.render?.props, theme: colorScheme === "dark" ? "深色" : "浅色" },
        },
        referenceRoot,
        view,
      );
      try {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
        await stagePaused(page, view);
        const errors = collectErrors(page);
        const query = new URLSearchParams({ board: region.board, region: region.name, part: "true" });
        await page.goto(`${boardsURL.rendered}?${query}`);
        await fontsLoaded(reference.page, reference.fonts);
        await reference.page.clock.runFor(5000);
        const selector = region.name === "PartDialog" ? ".fr > .nkdlg" : (region.roots[0] as string);
        const original = reference.page.locator(selector);
        await renderPart(page, original, region);
        const result = await comparePart(
          original,
          page.locator('[data-board-part="target"]'),
          `part-${region.board}-${region.name}-${colorScheme}`,
          info,
        );
        expect(result.error, `see ${result.diff ?? result.page}`).toBeUndefined();
        expect(errors).toEqual([]);
      } finally {
        await reference.close();
      }
    });
  }
}

for (const board of cases)
  for (const width of [1440, 390])
    for (const colorScheme of ["light", "dark"] as const) {
      test(`${board.name}${board.region ? " regions" : ""} ${width} ${colorScheme}: artboard diff and CSP interactions`, async ({
        browser,
        page,
        boardsURL,
      }, info) => {
        const view: Stage = {
          viewport: { width, height: 900 },
          colorScheme,
          timezoneId: "Asia/Shanghai",
          time: new Date("2026-10-24T04:00:00Z"),
        };
        const errors = collectErrors(page);
        await page.addInitScript(() => {
          document.addEventListener("securitypolicyviolation", (event) =>
            console.error(`CSP ${event.violatedDirective}: ${event.blockedURI}`),
          );
        });
        await page.setViewportSize(view.viewport);
        await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
        await stagePaused(page, view);
        await page.goto(`${boardsURL.url}/${board.name}${board.region ? "/regions" : ""}?theme=${colorScheme}`);
        await expect(page.locator(board.selector).first()).toBeAttached();
        await page.evaluate(() => document.fonts.ready.then(() => {}));
        const reference = await openBoard(
          browser,
          {
            file: `${board.name}.dc.html`,
            props: { [board.prop]: colorScheme === "dark" ? "深色" : "浅色" },
            engines: board.engines,
            actions: board.name === "AxApp" || board.region ? [["go", "ov"]] : [],
          },
          referenceRoot,
          view,
        );
        try {
          await expect(reference.page.locator(board.selector).first()).toBeAttached();
          await fontsLoaded(reference.page, reference.fonts);
          await Promise.all([boardObserversReady(page), boardObserversReady(reference.page)]);
          await page.clock.runFor(5000);
          await reference.page.clock.runFor(5000);
          // A region leaves out what its manifest omits, so its reference is the board without those parts of the demo's
          // regions (demo/regions.tsx), as in regions.test.ts. A style rather than removal, since the board re-renders on
          // every interaction.
          if (board.region) await reference.page.addStyleTag({ content: omitted(board.name, ["Shell", "Overview"]) });
          const scene = rulings.filter((ruling) => ruling.scene === `converted-${board.name}`);
          if (board.canvas) {
            expect(await page.locator("canvas").count()).toBe(await reference.page.locator("canvas").count());
            scene.push({
              scene: `converted-${board.name}`,
              basis: "animated design canvases; pinned engine and logic bytes checked by boards.test",
              wide: "boards-canvas.spec.ts: the converted engines draw their sources' fixed-seed frames; scripts/boards.test.ts pins every engine's bytes",
              board: { canvas: "canvas" },
              page: { canvas: "canvas" },
            });
          }
          const result = await compare(
            reference.page,
            page,
            scene,
            `converted-${board.name}${board.region ? "-regions" : ""}-${width}-${colorScheme}`,
            info,
          );
          await info.attach("artboard", { path: result.board, contentType: "image/png" });
          await info.attach("react", { path: result.page, contentType: "image/png" });
          expect.soft(result.error, `see ${result.diff ?? result.page}`).toBeUndefined();
          if (board.region) await regionMenus(page, reference.page, board.name, `${width}-${colorScheme}`, scene, info);
          else await boardInteractions(page, board.name);
          expect(errors).toEqual([]);
        } finally {
          await reference.close();
        }
      });
    }
