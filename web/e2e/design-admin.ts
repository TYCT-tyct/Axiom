import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { AdminState } from "./admin-data.ts";
import { usePricePolicy } from "./admin-finance-api.ts";
import { adminSuite } from "./admin-scenes.ts";
import { adminUrl } from "./apps.ts";
import type { BoardScene } from "./design/board.ts";
import { type BoardData, boardAccounts, boardData, boardNow, boardUsers } from "./design-admin-data.ts";
import { boardApprovals } from "./design-admin-data-approvals.ts";
import {
  boardAlerts,
  boardAudit,
  boardCalls,
  boardCodes,
  boardDiscrepancies,
  boardMonitor,
  boardOrders,
  boardPaidBatches,
  boardPlanCards,
  boardRefunds,
  boardRoles,
  boardSubscriptions,
} from "./design-admin-data-lists.ts";
import {
  boardAgent,
  boardAlerts as boardAlertRules,
  boardAnnouncements,
  boardCash,
  boardGateway,
  boardLegal,
  boardLimits,
  boardMail,
  boardMe,
  boardParser,
  boardPayments,
  boardRegistration,
  boardRouting,
  boardSearch,
  boardSignIn,
  boardSite,
} from "./design-admin-data-settings.ts";
import {
  boardCatalog,
  boardPlugins,
  boardPresets,
  boardPrices,
  boardRates,
  boardRules,
  boardSources,
  boardUpstreams,
} from "./design-admin-data-supply.ts";
import type { DesignScene } from "./design-map.ts";
import { pageHeading } from "./page-heading.ts";
import type { Scene } from "./scene.ts";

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

// What a scene changes in the mocked state: terms of its own, or the board's demo data put in by an adapter
// (design-admin-data.ts), in which case both sides run at the board's own "now".
export type Terms = ((state: unknown) => void) | { board: (state: AdminState, ad: BoardData) => void };
const fromBoard = (board: (state: AdminState, ad: BoardData) => void): Terms => ({ board });
// A pricing tab carries the sale tab's count, so its scene holds the board's prices too.
const both =
  (...adapters: ((state: AdminState, ad: BoardData) => void)[]) =>
  (state: AdminState, ad: BoardData) => {
    for (const adapt of adapters) adapt(state, ad);
  };

const harbor = fromBoard((state, ad) => boardUpstreams(state, ad, "harbor"));

// [design scene, admin scene, the board's page, fonts.json page, the board's terms for the mocked state]
export const adminPages: [string, string, Go | { page: string }, string, Terms?][] = [
  ["admin pricing-policy", "pricing-policy", ["pricing", { tab: "policy" }], "admin/pages/pricing", boardPolicy],
  ["admin suppliers", "suppliers", ["suppliers", { tab: "list" }], "admin/pages/suppliers", fromBoard(boardUpstreams)],
  [
    "admin upstream-keys",
    "upstream-keys",
    ["suppliers", { tab: "keys" }],
    "admin/pages/suppliers",
    fromBoard(boardUpstreams),
  ],
  ["admin supplier", "supplier", ["supplier:harbor"], "admin/pages/supplier", harbor],
  ["admin egress", "suppliers/egress-proxies", ["egress"], "admin/egress/page"],
  [
    "admin upstream-inbox",
    "upstream-inbox",
    ["suppliers", { tab: "inbox" }],
    "admin/pages/suppliers",
    fromBoard(boardUpstreams),
  ],
  ["admin supplier-models", "supplier-models", ["supplier:harbor", { tab: "models" }], "admin/pages/supplier", harbor],
  ["admin supplier-keys", "supplier-keys", ["supplier:harbor", { tab: "keys" }], "admin/pages/supplier", harbor],
  ["admin supplier-sync", "supplier-sync", ["supplier:harbor", { tab: "bill" }], "admin/pages/supplier", harbor],
  ["admin supplier-settings", "supplier-settings", ["supplier:harbor", { tab: "set" }], "admin/pages/supplier", harbor],
  [
    "admin routing-models",
    "routing",
    ["routing", { tab: "models" }],
    "admin/pages/routing",
    fromBoard(both(boardUpstreams, boardPrices)),
  ],
  [
    "admin routing-presets",
    "routing-presets",
    ["routing", { tab: "presets" }],
    "admin/pages/routing",
    fromBoard(boardPresets),
  ],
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
  ["admin plugins", "plugins", ["plugins", { tab: "all" }], "admin/pages/plugins", fromBoard(boardPlugins)],
  ["admin monitor", "monitor", ["ops", { tab: "live" }], "admin/pages/monitor", fromBoard(boardMonitor)],
  [
    "admin alert-events",
    "alert-events",
    ["ops", { tab: "alerts" }],
    "admin/pages/alert-events",
    fromBoard(boardAlerts),
  ],
  ["admin users", "users", ["users", { tab: "users" }], "admin/pages/users", fromBoard(boardUsers)],
  ["admin user-accounts", "user-accounts", ["users", { tab: "accts" }], "admin/pages/users", fromBoard(boardAccounts)],
  ["admin user-roles", "user-roles", ["users", { tab: "grants" }], "admin/pages/users", fromBoard(boardRoles)],
  [
    "admin subscription-plans",
    "subscription-plans",
    ["subs", { tab: "plans" }],
    "admin/pages/subscriptions",
    fromBoard(boardPlanCards),
  ],
  [
    "admin order-batches",
    "order-batches",
    ["money", { tab: "batches" }],
    "admin/pages/orders",
    fromBoard(boardPaidBatches),
  ],
  [
    "admin order-refunds",
    "order-refunds",
    ["money", { tab: "refunds" }],
    "admin/pages/orders",
    fromBoard(boardRefunds),
  ],
  [
    "admin payment-discrepancies",
    "payment-discrepancies",
    ["money", { tab: "disputes" }],
    "admin/pages/orders",
    fromBoard(boardDiscrepancies),
  ],
  ["admin audit", "audit", ["audit"], "admin/pages/audit", fromBoard(boardAudit)],
  ["admin calls", "calls", ["calls"], "admin/pages/calls", fromBoard(boardCalls)],
  [
    "admin models",
    "models",
    ["models", { tab: "catalog" }],
    "admin/pages/models",
    fromBoard(both(boardUpstreams, boardPrices)),
  ],
  [
    "admin model-authors",
    "model-authors",
    ["models", { tab: "authors" }],
    "admin/pages/models",
    fromBoard(boardCatalog),
  ],
  [
    "admin routing-defaults",
    "routing-defaults",
    ["routing", { tab: "defaults" }],
    "admin/pages/routing",
    fromBoard(both(boardPresets, boardRouting)),
  ],
  ["admin plugins-web", "plugins-web", ["plugins", { tab: "web" }], "admin/pages/plugins", fromBoard(boardSearch)],
  ["admin plugins-file", "plugins-file", ["plugins", { tab: "file" }], "admin/pages/plugins", fromBoard(boardParser)],
  ["admin legal-documents", "legal-documents", ["s-legal"], "admin/pages/legal-documents", fromBoard(boardLegal)],
  ["admin settings-sign-in", "settings-sign-in", ["s-signin"], "admin/pages/settings-sign-in", fromBoard(boardSignIn)],
  [
    "admin settings-registration",
    "settings-registration-folded",
    ["s-reg"],
    "admin/pages/settings-registration",
    fromBoard(boardRegistration),
  ],
  [
    "admin settings-limits",
    "settings-limits-folded",
    ["s-limits"],
    "admin/pages/settings-limits",
    fromBoard(boardLimits),
  ],
  ["admin rate-limits", "rate-limits", ["s-rate"], "admin/pages/rate-limits"],
  [
    "admin settings-payments",
    "settings-payments",
    ["s-pay"],
    "admin/pages/settings-payments",
    fromBoard(boardPayments),
  ],
  ["admin settings-mail", "settings-mail", ["s-mail"], "admin/pages/settings-mail", fromBoard(boardMail)],
  [
    "admin alert-configuration",
    "alert-configuration-folded",
    ["s-alerts"],
    "admin/pages/alert-configuration",
    fromBoard(boardAlertRules),
  ],
  ["admin settings-agent", "settings-agent-folded", ["s-agent"], "admin/pages/settings-agent", fromBoard(boardAgent)],
  ["admin home", "home", ["overview"], "admin/pages/home"],
  ["admin approvals", "approvals", ["approvals"], "admin/pages/approvals", fromBoard(boardApprovals)],
  ["admin settings", "settings", ["s-site"], "admin/pages/settings-site", fromBoard(boardSite)],
  ["admin settings-sessions", "settings-sessions-folded", ["s-session"], "admin/pages/settings-sessions"],
  [
    "admin settings-gateway",
    "settings-gateway-folded",
    ["s-gateway"],
    "admin/pages/settings-gateway",
    fromBoard(boardGateway),
  ],
  ["admin user-tiers", "user-tiers", ["users", { tab: "tiers" }], "admin/pages/users", fromBoard(boardAccounts)],
  ["admin orders", "orders", ["money", { tab: "orders" }], "admin/pages/orders", fromBoard(boardOrders)],
  ["admin order-cash", "order-cash", ["money", { tab: "cash" }], "admin/pages/orders", fromBoard(boardCash)],
  ["admin me", "me", ["me"], "admin/pages/me", fromBoard(boardMe)],
  [
    "admin subscriptions",
    "subscriptions",
    ["subs", { tab: "subs" }],
    "admin/pages/subscriptions",
    fromBoard(boardSubscriptions),
  ],
  ["admin redeem-codes", "redeem-codes", ["redeem"], "admin/pages/redeem-codes", fromBoard(boardCodes)],
  ["admin announcements", "announcements", ["ann"], "admin/pages/announcements", fromBoard(boardAnnouncements)],
  ["admin enroll", "enroll", { page: "绑定验证器" }, "admin/auth/enroll"],
  ["admin sign-in", "sign-in", { page: "登录" }, "admin/auth/sign-in"],
  ["admin mfa", "mfa", { page: "两步验证" }, "admin/auth/mfa"],
];

const egress: Scene = {
  name: "suppliers/egress-proxies",
  signedIn: true,
  open: async (page) => {
    await page.goto(adminUrl("suppliers/egress-proxies"));
    await pageHeading(page);
  },
};

export const adminDesignScenes: DesignScene[] = adminPages.map(([name, scene, go, page, terms]) => ({
  name,
  suite: scene === egress.name ? { ...adminSuite, scenes: [egress] } : adminSuite,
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
