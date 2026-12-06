import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { adminSuite } from "./admin-scenes.ts";
import { adminUrl } from "./apps.ts";
import { type BoardView, boardOutlines, diffOutlines, type Outline, pageOutline } from "./design/structure.ts";
import { kept } from "./design/structure-kept.ts";
import { adminPages } from "./design-admin.ts";

// The admin against the AxAdmin board by structure (docs/frontend.md「截图对比」): the headings, tabs, columns, options,
// buttons, section titles and field labels, whatever the data. The board runs in node, so no browser draws it; the page is
// opened with the normal admin mocks. AXIOM_DESIGN_OUT, when set, gets structure.json: every outline and difference.
//   AXIOM_DESIGN_OUT=/tmp/design pnpm --dir web e2e design-structure.spec

const board = join(import.meta.dirname, "../packages/boards/inputs/AxAdmin.dc.html");
test.skip(
  !existsSync(board.replace(/\.dc\.html$/, ".logic.html")),
  "the pinned AxAdmin board is not in the repository",
);

// The apps ask the API for their version to notice a deployment; the mocks answer AXIOM_VERSION. Read the stamp from the
// build, so no page shows the "Axiom has been updated" banner (as design.spec.ts does).
if (!process.env.AXIOM_VERSION) {
  const html = await (await fetch(adminUrl())).text();
  const entry = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
  const stamp = entry && (await (await fetch(adminUrl(entry))).text()).match(/axiom v[^"'`]+/)?.[0];
  if (!stamp) throw new Error("the admin build carries no version stamp: run just web-embed first");
  process.env.AXIOM_VERSION = stamp;
}

test.use({ timezoneId: "Asia/Shanghai", viewport: { width: 1440, height: 900 } });

const views = boardOutlines(board);
const viewName = (route: string, tab?: string) => (tab ? `${route}:${tab}` : route);
const byName = new Map(views.map((view) => [viewName(view.route, view.tab), view]));

// A mapped page names its board view by adGo's route and tab. A sign-in page is a prop of the board, not a view, and a
// page of one record (adGo "supplier:harbor") is a view the board's page function reaches only with an id.
const pages = adminPages.map(([name, scene, go]) => ({
  name,
  scene,
  view: Array.isArray(go) ? viewName(go[0], go[1]?.tab) : undefined,
}));
const mapped = pages.flatMap((page) => (page.view && byName.has(page.view) ? [{ ...page, view: page.view }] : []));
const mappedViews = new Set(mapped.map((page) => page.view));
const unmapped = {
  boardViews: [...byName.keys()].filter((name) => !mappedViews.has(name)),
  productScenes: pages.filter((page) => !mapped.some((m) => m.name === page.name)).map((page) => page.name),
};

const out = process.env.AXIOM_DESIGN_OUT && join(process.env.AXIOM_DESIGN_OUT, "structure.json");
// Tests run one after another in one worker and a failed test restarts the worker, so the file carries the result on.
function record(view: string, entry: { board: Outline; page: Outline; differences: string[] }) {
  if (!out) return;
  mkdirSync(join(out, ".."), { recursive: true });
  const all = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : { views: {} };
  all.views[view] = entry;
  all.unmapped = unmapped;
  writeFileSync(out, `${JSON.stringify(all, null, 2)}\n`);
}

for (const { name, scene, view } of mapped) {
  test(`${name} (${view})`, async ({ page }) => {
    const reference = byName.get(view) as BoardView;
    const suite = adminSuite;
    const found = suite.scenes.find((s) => s.name === scene);
    if (!found) throw new Error(`the admin has no scene ${scene}`);
    await page.addInitScript(() => localStorage.setItem("axiom.language", "zh"));
    await suite.prepare(page, found);
    await found.open(page);
    await page.waitForLoadState("networkidle");
    const actual = await pageOutline(page);
    const differences = diffOutlines(
      reference.outline,
      actual,
      kept.filter((entry) => entry.view === view),
    );
    record(view, { board: reference.outline, page: actual, differences });
    expect(differences, `${name} differs from the board's ${view}`).toEqual([]);
  });
}

test("every kept entry names a view of the board", () => {
  const stale = kept.filter((entry) => !byName.has(entry.view)).map((entry) => `${entry.view}: ${entry.item}`);
  expect(stale).toEqual([]);
});
