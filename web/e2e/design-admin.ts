import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { AdminState } from "./admin-data.ts";
import { usePricePolicy } from "./admin-finance-api.ts";
import { adminSuite } from "./admin-scenes.ts";
import { subscriptionsOf } from "./admin-subscriptions-api.ts";
import type { BoardScene } from "./design/board.ts";
import { type BoardData, boardAccounts, boardData, boardNow, boardUsers } from "./design-admin-data.ts";
import { boardCatalog, boardPrices, boardRates, boardRules, boardSources } from "./design-admin-data-supply.ts";
import { type DesignScene, demoTime } from "./design-map.ts";

// The admin's pages against the AxAdmin boards (docs/frontend.md「截图对比」). The three boards are one Component at three
// sizes; adGo is its own way to a page, with the tab in its second argument, and `page` is the prop that opens the
// signed-out screens. A page adds an entry to adminPages, and its rulings in design/rulings.ts.
type Go = [string, Record<string, string>?];

const adminBoards = (go: Go | { page: string }): Record<number, BoardScene & { height: number }> => {
  const at = "page" in go ? { props: { page: go.page } } : { actions: [["adGo", ...go]] as [string, ...unknown[]][] };
  return {
    1440: { file: "AxAdmin.dc.html", height: 900, ...at },
    820: { file: "AxAdminTablet.dc.html", height: 1180, ...at },
    390: { file: "AxAdminPhone.dc.html", height: 844, ...at },
  };
};

const schemes = { light: { theme: "浅色" }, dark: { theme: "深色" } };

type Face = { family: string; weight: string; axes?: { wght?: number | number[] } };
const { faces }: { faces: Face[] } = JSON.parse(
  readFileSync(new URL("../scripts/fonts/sources.json", import.meta.url), "utf8"),
);
const adminFaces = Object.fromEntries(
  [
    ["Axiom Sans", "Axiom Sans"],
    ["Axiom Mono", "Axiom Mono"],
    ["Axiom CJK", "Axiom CJK Admin"],
  ].map(([board, shipped]) => [board, faces.find(({ family }) => family === shipped)]),
);

// The board draws in the admin's faces at their pinned weight axes: its source MiSans would draw the Regular at wght 400,
// where the shipped face is instanced at 330 (docs/frontend.md「字体」).
async function inAdminFaces(board: Page) {
  await board.evaluate((fonts) => {
    for (const rule of [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const face = fonts[rule.style.getPropertyValue("font-family").replaceAll(/["']/g, "")];
      if (!face) continue;
      rule.style.setProperty("font-weight", face.weight);
      const axis = face.axes?.wght;
      if (typeof axis === "number") rule.style.setProperty("font-variation-settings", `"wght" ${axis}`);
    }
  }, adminFaces);
  await board.evaluate(() => document.fonts.ready.then(() => {}));
}

// The pricing policy the board shows (1.15 times cost, 3%, 10%, 5%), so its rows hold the same values.
function boardPolicy(state: unknown) {
  usePricePolicy(state as AdminState, {
    rev: 1,
    floor_multiplier: "1.15",
    change_ratio: "0.03",
    max_increase_ratio: "0.1",
    byok_fee_bps: 500,
  });
}

// The subscription plans the board sells (开发者月包, 团队月包, 周体验包), in the yuan it prices them in.
function boardPlans(state: unknown) {
  const [first, second, third] = subscriptionsOf(state as AdminState).plans;
  const yuan = (units: string) => ({ amount: `${units}000000000`, currency: "CNY" });
  const rows = [
    [first, "开发者月包", "99", "20", 2_592_000],
    [second, "团队月包", "499", "120", 2_592_000],
    [third, "周体验包", "19", "5", 604_800],
  ] as const;
  for (const [plan, name, price, quota, term] of rows) {
    if (plan)
      Object.assign(plan, { name, price: yuan(price), quota: `${quota}000000000`, term_seconds: term, active: true });
  }
}

// The paid batches the page asks for are those of its last day, by the page's clock, which a scene fixes at the boards' own
// "today" (demoTime); the mocked batches are dated by this computer's, so they are moved to the page's day.
function boardBatches(state: unknown) {
  (state as AdminState).paidBatches.forEach((batch, at) => {
    batch.created_at = new Date(demoTime.getTime() - (at + 1) * 30 * 60_000).toISOString();
  });
}

// What a scene changes in the mocked state: terms of its own, or the board's demo data put in by an adapter
// (design-admin-data.ts), in which case both sides run at the board's own "now".
type Terms = ((state: unknown) => void) | { board: (state: AdminState, ad: BoardData) => void };
const fromBoard = (board: (state: AdminState, ad: BoardData) => void): Terms => ({ board });
// A pricing tab carries the sale tab's count, so its scene holds the board's prices too.
const both =
  (...adapters: ((state: AdminState, ad: BoardData) => void)[]) =>
  (state: AdminState, ad: BoardData) => {
    for (const adapt of adapters) adapt(state, ad);
  };

// [design scene, admin scene, the board's page, fonts.json page, the board's terms for the mocked state]
const adminPages: [string, string, Go | { page: string }, string, Terms?][] = [
  ["admin pricing-policy", "pricing-policy", ["pricing", { tab: "policy" }], "admin/pages/pricing", boardPolicy],
  ["admin suppliers", "suppliers", ["suppliers", { tab: "list" }], "admin/pages/suppliers"],
  ["admin upstream-keys", "upstream-keys", ["suppliers", { tab: "keys" }], "admin/pages/suppliers"],
  ["admin supplier", "supplier", ["supplier:harbor"], "admin/pages/supplier"],
  ["admin routing-models", "routing", ["routing", { tab: "models" }], "admin/pages/routing"],
  ["admin routing-presets", "routing-presets", ["routing", { tab: "presets" }], "admin/pages/routing"],
  [
    "admin routing-sources",
    "routing-source-classes",
    ["routing", { tab: "sources" }],
    "admin/pages/routing",
    fromBoard(boardSources),
  ],
  ["admin pricing", "pricing", ["pricing", { tab: "publish" }], "admin/pages/pricing", fromBoard(boardPrices)],
  [
    "admin pricing-rules",
    "pricing-rules",
    ["pricing", { tab: "rules" }],
    "admin/pages/pricing",
    fromBoard(both(boardRules, boardPrices)),
  ],
  [
    "admin exchange-rates",
    "exchange-rates",
    ["pricing", { tab: "fx" }],
    "admin/pages/pricing",
    fromBoard(both(boardRates, boardPrices)),
  ],
  ["admin plugins", "plugins", ["plugins", { tab: "all" }], "admin/pages/plugins"],
  ["admin monitor", "monitor", ["ops", { tab: "live" }], "admin/pages/monitor"],
  ["admin alert-events", "alert-events", ["ops", { tab: "alerts" }], "admin/pages/alert-events"],
  ["admin users", "users", ["users", { tab: "users" }], "admin/pages/users", fromBoard(boardUsers)],
  ["admin user-accounts", "user-accounts", ["users", { tab: "accts" }], "admin/pages/users", fromBoard(boardAccounts)],
  ["admin user-roles", "user-roles", ["users", { tab: "grants" }], "admin/pages/users", fromBoard(boardUsers)],
  [
    "admin subscription-plans",
    "subscription-plans",
    ["subs", { tab: "plans" }],
    "admin/pages/subscriptions",
    boardPlans,
  ],
  ["admin order-batches", "order-batches", ["money", { tab: "batches" }], "admin/pages/orders", boardBatches],
  ["admin order-refunds", "order-refunds", ["money", { tab: "refunds" }], "admin/pages/orders"],
  ["admin payment-discrepancies", "payment-discrepancies", ["money", { tab: "disputes" }], "admin/pages/orders"],
  ["admin audit", "audit", ["audit"], "admin/pages/audit"],
  ["admin calls", "calls", ["calls"], "admin/pages/calls"],
  ["admin models", "models", ["models", { tab: "catalog" }], "admin/pages/models", fromBoard(boardCatalog)],
  [
    "admin model-authors",
    "model-authors",
    ["models", { tab: "authors" }],
    "admin/pages/models",
    fromBoard(boardCatalog),
  ],
  ["admin routing-defaults", "routing-defaults", ["routing", { tab: "defaults" }], "admin/pages/routing"],
  ["admin plugins-web", "plugins-web", ["plugins", { tab: "web" }], "admin/pages/plugins"],
  ["admin plugins-file", "plugins-file", ["plugins", { tab: "file" }], "admin/pages/plugins"],
  ["admin legal-documents", "legal-documents", ["s-legal"], "admin/pages/legal-documents"],
  ["admin settings-sign-in", "settings-sign-in", ["s-signin"], "admin/pages/settings-sign-in"],
  ["admin settings-registration", "settings-registration-folded", ["s-reg"], "admin/pages/settings-registration"],
  ["admin settings-limits", "settings-limits-folded", ["s-limits"], "admin/pages/settings-limits"],
  ["admin rate-limits", "rate-limits", ["s-rate"], "admin/pages/rate-limits"],
  ["admin settings-payments", "settings-payments", ["s-pay"], "admin/pages/settings-payments"],
  ["admin settings-mail", "settings-mail", ["s-mail"], "admin/pages/settings-mail"],
  ["admin alert-configuration", "alert-configuration-folded", ["s-alerts"], "admin/pages/alert-configuration"],
  ["admin settings-agent", "settings-agent-folded", ["s-agent"], "admin/pages/settings-agent"],
  ["admin sign-in", "sign-in", { page: "登录" }, "admin/auth/sign-in"],
  ["admin mfa", "mfa", { page: "两步验证" }, "admin/auth/mfa"],
];

export const adminDesignScenes: DesignScene[] = adminPages.map(([name, scene, go, page, terms]) => ({
  name,
  suite: adminSuite,
  scene,
  fonts: ["admin", page],
  boards: adminBoards(go),
  schemes,
  textRasterization: "unhinted",
  account:
    terms &&
    (async (state: unknown, board?: Page) => {
      if (!("board" in terms)) return terms(state);
      if (!board) throw new Error(`${name} reads the board's demo data: open the board first`);
      terms.board(state as AdminState, await boardData(board));
    }),
  time: terms && "board" in terms ? boardNow : undefined,
  prepareComparison: inAdminFaces,
}));
