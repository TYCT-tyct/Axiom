import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { readBoard } from "../packages/boards/source.ts";
import type { AdminState } from "./admin-data.ts";
import { adminSuite } from "./admin-scenes.ts";
import { adminUrl } from "./apps.ts";
import { boardDemo, boardOutline, boardOutlines, diffOutlines, type Outline, pageOutline } from "./design/structure.ts";
import { kept } from "./design/structure-kept.ts";
import { adminPages, type Terms } from "./design-admin.ts";
import { boardNow } from "./design-admin-data.ts";
import { pageHeading } from "./page-heading.ts";
import type { Scene } from "./scene.ts";

// The admin against the AxAdmin board by structure (docs/frontend.md「截图对比」): the headings, tabs, columns, options,
// buttons, section titles and field labels, whatever the data. The board runs in node, so no browser draws it; the page is
// opened with the normal admin mocks. Every view of the board is compared or listed in design/structure-kept.ts as
// not-compared, and the last test fails on one that is neither. AXIOM_DESIGN_OUT, when set, gets structure.json, written
// fresh by each run: the commit, the board's hashes, and for every view whether it was compared and what differed. Run
// with one worker: the last test collects what the others wrote.
//   AXIOM_DESIGN_OUT=/tmp/design pnpm --dir web e2e design-structure.spec --workers=1

const inputs = join(import.meta.dirname, "../packages/boards/inputs");
const board = readBoard(join(inputs, "AxAdmin.dc.html"));

// The apps ask the API for their version to notice a deployment; the mocks answer AXIOM_VERSION. Read the stamp from the
// build, so no page shows the "Axiom has been updated" banner (as design.spec.ts does).
if (!process.env.AXIOM_VERSION) {
  const html = await (await fetch(adminUrl())).text();
  const entry = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
  const stamp = entry && (await (await fetch(adminUrl(entry))).text()).match(/axiom v[^"'`]+/)?.[0];
  if (!stamp) throw new Error("the admin build carries no version stamp: run just web-embed first");
  process.env.AXIOM_VERSION = stamp;
}
// Set in the process that lists the tests, before it starts the workers that inherit it: the id of this run.
process.env.AXIOM_STRUCTURE_RUN ??= String(Date.now());

test.use({ timezoneId: "Asia/Shanghai", viewport: { width: 1440, height: 900 } });

const views = boardOutlines(board);
// The board's demo data, for the scenes that show it (a scene's terms, design-admin.ts): an empty list would hide the
// columns and actions the board draws, so those scenes run on the board's own rows at the board's own "now".
const demo = boardDemo(board);
const byName = new Map(views.map((view) => [view.view, view]));

// A page of the product opened by its address, where no scene of the suite reaches it.
const at = (path: string): Scene => ({
  name: path,
  signedIn: true,
  open: async (page: Page) => {
    await page.goto(adminUrl(path));
    await pageHeading(page);
  },
});
const scene = (name: string) => adminSuite.scenes.find((s) => s.name === name) ?? at(name);

// The product page of each board view. The first part is design-admin.ts's table (adGo's route and tab, or the board's
// `page` prop for a sign-in screen); the rest are the views that table had no board scene for.
const authViews: Record<string, string> = { 登录: "login", 两步验证: "mfa" };
const compared = new Map<string, { scene: Scene; page: string; terms?: Terms }>();
for (const [page, name, go, , terms] of adminPages) {
  const view = Array.isArray(go) ? [go[0], go[1]?.tab].filter(Boolean).join(":") : authViews[go.page];
  if (view) compared.set(view, { scene: scene(name), page, terms });
}
const more: [string, string, Terms?][] = [
  ["overview", "home"],
  ["approvals", "approvals", { board: (await import("./design-admin-data-lists.ts")).boardApprovals }],
  ["s-site", "settings", { board: (await import("./design-admin-data-settings.ts")).boardSite }],
  ["s-session", "settings/sessions"],
  ["s-gateway", "settings/gateway", { board: (await import("./design-admin-data-settings.ts")).boardGateway }],
  ["users:tiers", "users/tiers", { board: (await import("./design-admin-data.ts")).boardAccounts }],
  ["money:orders", "orders", { board: (await import("./design-admin-data-lists.ts")).boardOrders }],
  ["money:cash", "orders/cash", { board: (await import("./design-admin-data-settings.ts")).boardCash }],
  ["me", "me", { board: (await import("./design-admin-data-settings.ts")).boardMe }],
  ["subs:subs", "subscriptions", { board: (await import("./design-admin-data-lists.ts")).boardSubscriptions }],
  ["redeem", "redeem-codes", { board: (await import("./design-admin-data-lists.ts")).boardCodes }],
  ["egress", "suppliers/egress-proxies"],
  ["suppliers:inbox", "upstream-inbox"],
  ["ann", "announcements", { board: (await import("./design-admin-data-settings.ts")).boardAnnouncements }],
  ["enrol", "enroll"],
  ["supplier:harbor:models", "supplier-models"],
  ["supplier:harbor:keys", "supplier-keys"],
  ["supplier:harbor:bill", "supplier-sync"],
  ["supplier:harbor:set", "supplier-settings"],
];
for (const [view, name, terms] of more) compared.set(view, { scene: scene(name), page: name, terms });

const notCompared = new Map(kept.filter((entry) => entry.kind === "not-compared").map((entry) => [entry.view, entry]));

const out = process.env.AXIOM_DESIGN_OUT;
const results = out && join(out, `.structure-${process.env.AXIOM_STRUCTURE_RUN}`);
type Result =
  | { status: "started" }
  | { status: "failed-to-run"; error: string }
  | { status: "compared"; page: string; board: Outline; actual: Outline; differences: string[] };
const resultFile = (view: string) => results && join(results, `${view.replaceAll(":", "_")}.json`);
function record(view: string, result: Result) {
  const file = resultFile(view);
  if (!file) return;
  mkdirSync(results as string, { recursive: true });
  writeFileSync(file, JSON.stringify(result));
}

for (const [view, { scene: shown, page: name, terms }] of compared) {
  test(`${view} (${name})`, async ({ page }) => {
    const reference = byName.get(view);
    if (!reference) throw new Error(`the board has no view ${view}`);
    // A run killed by the timeout leaves this marker and no result.
    record(view, { status: "started" });
    let actual: Outline;
    let want: Outline;
    try {
      want = await boardOutline(page, reference.html);
      await page.addInitScript(() => localStorage.setItem("axiom.language", "zh"));
      if (terms && "board" in terms) await page.clock.setFixedTime(boardNow);
      const state = await adminSuite.prepare(page, shown);
      if (terms) "board" in terms ? terms.board(state as AdminState, demo) : terms(state);
      await shown.open(page);
      await page.waitForLoadState("networkidle");
      actual = await pageOutline(page);
    } catch (error) {
      record(view, {
        status: "failed-to-run",
        error: String(error instanceof Error ? error.message : error).split("\n")[0] as string,
      });
      throw error;
    }
    const differences = diffOutlines(
      want,
      actual,
      kept.filter((entry) => entry.view === view && entry.kind !== "not-compared"),
    );
    record(view, { status: "compared", page: name, board: want, actual, differences });
    expect(differences, `${name} differs from the board's ${view}`).toEqual([]);
  });
}

// What is neither compared nor listed, and what is listed without needing to be, fails here, after the rest.
test("every view of the board is compared or listed as not compared", () => {
  const unaccounted = views.map((v) => v.view).filter((view) => !compared.has(view) && !notCompared.has(view));
  const missing = [...compared.keys()].filter((view) => !byName.has(view));
  const stale = [...notCompared.keys()].filter((view) => !byName.has(view) || compared.has(view));
  const unknown = kept.filter((entry) => !byName.has(entry.view)).map((entry) => entry.view);
  expect({ unaccounted, missing, stale, unknown }).toEqual({ unaccounted: [], missing: [], stale: [], unknown: [] });
});

const sha = (file: string) =>
  createHash("sha256")
    .update(readFileSync(join(inputs, file)))
    .digest("hex");

test("write structure.json", () => {
  test.skip(!out || !results, "set AXIOM_DESIGN_OUT to write structure.json");
  const dir = results as string;
  const read = (view: string) => {
    const file = resultFile(view);
    return file && existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Result) : undefined;
  };
  // One status per view; only a compared view has differences and a count.
  const entries = views.map(({ view, outline }) => {
    const result = read(view);
    const note = notCompared.get(view);
    if (note) return [view, { status: "not-compared", board: outline, basis: note.basis }] as const;
    if (!result) return [view, { status: "not-run", board: outline }] as const;
    if (result.status === "started") {
      return [view, { status: "failed-to-run", error: "interrupted: timeout or crash", board: outline }] as const;
    }
    if (result.status === "failed-to-run") return [view, { ...result, board: outline }] as const;
    return [view, { ...result, count: result.differences.length }] as const;
  });
  const status = (name: string) => entries.filter(([, entry]) => entry.status === name);
  const comparedViews = entries.flatMap(([, entry]) => (entry.status === "compared" ? [entry] : []));
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim();
  const report = {
    commit: dirty ? `${head}+dirty` : head,
    board: Object.fromEntries(["head", "logic", "template"].map((part) => [part, sha(`AxAdmin.${part}.html`)])),
    totals: {
      views: entries.length,
      compared: comparedViews.length,
      identical: comparedViews.filter((entry) => entry.count === 0).length,
      withDifferences: comparedViews.filter((entry) => entry.count > 0).length,
      differences: comparedViews.reduce((sum, entry) => sum + entry.count, 0),
      failedToRun: status("failed-to-run").length,
      notRun: status("not-run").length,
      notCompared: status("not-compared").length,
    },
    views: Object.fromEntries(entries),
  };
  mkdirSync(out as string, { recursive: true });
  writeFileSync(join(out as string, "structure.json"), `${JSON.stringify(report, null, 2)}\n`);
  rmSync(dir, { recursive: true, force: true });
  expect(readdirSync(out as string)).toContain("structure.json");
});
