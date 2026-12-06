import type { Ruling } from "./rulings.ts";

// The admin's list pages against the AxAdmin boards (web/e2e/design-admin.ts): orders, subscriptions, platform roles,
// calls, the audit log, alerts and the monitor. Each scene feeds the mock the board's own demo data
// (design-admin-data-lists.ts), so a ruling below names only what the API cannot carry or what the product keeps.
// The monitor's scene is listed with the supply pages' for the frame's rulings (admin-supply-rulings.ts).
export const listsScenes = [
  "admin alert-events",
  "admin audit",
  "admin calls",
  "admin order-batches",
  "admin order-refunds",
  "admin payment-discrepancies",
  "admin subscription-plans",
  "admin user-roles",
];

type Where = { board?: string; page?: string };
const rule = (scene: string, basis: string, where: Where, more: Partial<Ruling> = {}): Ruling => ({
  scene,
  basis,
  ...(where.board ? { board: { selector: where.board } } : {}),
  ...(where.page ? { page: { selector: where.page } } : {}),
  ...more,
});

// The tick cells (row, column) of the role matrix where the board's tick is not what the built-in role holds.
const untrueTicks = [
  [1, 3],
  [1, 4],
  [1, 5],
  [3, 4],
  [4, 3],
];
const matrix = "#main table[aria-label='每个角色能做什么']";
const people = "#main table[aria-label='平台角色']";

const roles: Ruling[] = [
  rule(
    "admin user-roles",
    "the board's avatar colour is its demo's choice per row; the API has none, so every avatar is the accent wash",
    { board: ".adtc:not(:has(.admx2)) tbody .qav", page: `${people} tbody .qav` },
  ),
  rule(
    "admin user-roles",
    "docs/frontend.md:189: a name's Chinese outside the admin's own words is not in its subset, and 500 is drawn at 400",
    { board: ".adtc:not(:has(.admx2)) tbody .qkn > b", page: `${people} tbody [class*='_name_']` },
    { glyphs: true },
  ),
  rule(
    "admin user-roles",
    "docs/frontend.md:275: a list writes a time older than an hour as 11-23 10:02, where the board writes 今天 10:02",
    {
      board: ".adtc:not(:has(.admx2)) tbody tr:nth-child(3) > :nth-child(3)",
      page: `${people} tbody tr:nth-child(3) > :nth-child(3)`,
    },
  ),
  rule(
    "admin user-roles",
    "docs/frontend.md:46: the roles are the built-in ones of the accounts migration, and the viewer does not read the audit log, so it is 只读, not 只读审计",
    {
      board: ".adtc:not(:has(.admx2)) tr > :nth-child(2)",
      page: `${people} tr > :nth-child(2)`,
    },
    { columns: true },
  ),
  rule(
    "admin user-roles",
    "docs/frontend.md:46: the viewer does not read the audit log (accounts baseline migration), so its column is 只读, not 只读审计",
    { board: ".admx2 thead th:nth-child(5)", page: `${matrix} thead th:nth-child(5)` },
  ),
  rule(
    "admin user-roles",
    "a tick is what the built-in role holds in the accounts baseline migration (users/role-matrix.tsx): the finance, support and viewer roles do not read the dashboard or the audit log, support gives no credit, and finance has no sites.manage for refunds",
    {
      board: untrueTicks.map(([row, cell]) => `.admx2 tbody tr:nth-child(${row}) > :nth-child(${cell})`).join(", "),
      page: untrueTicks.map(([row, cell]) => `${matrix} tbody tr:nth-child(${row}) > :nth-child(${cell})`).join(", "),
    },
  ),
  rule(
    "admin user-roles",
    "docs/frontend.md:46: a new grant is made by the operator on the command line (setPlatformGrant only restores a grant that existed), so there is no 授予角色",
    { board: ".qph [data-act=grantEdit]" },
  ),
  rule(
    "admin user-roles",
    "docs/frontend.md:46: the list keeps its search and its 有角色/全部 filter, in the card's head where the board has none",
    { page: "#main search" },
  ),
];

const plans: Ruling[] = [
  rule(
    "admin subscription-plans",
    "a plan's on-sale state is changed in its edit dialog, which asks for the reason (ChangeDialog); the card shows the state, not a switch that would change it unasked",
    { board: ".adplan .qch > :last-child", page: "#main .qch > :last-child" },
  ),
  rule(
    "admin subscription-plans",
    "docs/domains/billing.md:50: what a call draws on once a window is used up is the account's billing order, not the plan's, so the card has no 用完之后",
    { board: ".adplan .adfs > div:nth-child(2)" },
    { omitted: true },
  ),
  rule(
    "admin subscription-plans",
    "the page lists the plans on sale by default (docs/frontend.md:46), so the scene's plans are all on sale where the board's 周体验包 is off and greyed",
    { board: ".adplan.off .adplp", page: "#main section:nth-of-type(3) > b" },
  ),
  rule(
    "admin subscription-plans",
    "an amount of credit is written with the money format's two decimals (format.ts money), where the board writes ¥20",
    { board: ".adplan .adfs > div:first-child dd", page: "#main .qcard dl > div:first-child dd" },
  ),
  rule(
    "admin subscription-plans",
    "docs/frontend.md:46: the list of plans keeps its 仅启用/含已停用 filter, beside the page's button",
    { page: "#main [role=radiogroup]" },
  ),
  rule(
    "admin subscription-plans",
    "the 订阅 tab does not count the refunds waiting for approval: a grant's refund proposal is read per account, and no list op gives the site's waiting ones",
    { board: ".adtabs em" },
    { omitted: true },
  ),
  rule(
    "admin subscription-plans",
    "the share is the summary's basis points (2650 for 31 of 117 holders), which round to 27%, where the board rounds the ratio to 26%",
    {
      board: ".adplan:nth-child(2) .adplb > :last-child",
      page: "#main .qcard:nth-child(2) [class*='_share_'] > :last-child",
    },
  ),
];

// The rulings the other scenes had before they were given the board's data; each scene's own list replaces its part.
const toolbarEdges = (scene: string) =>
  rule(scene, "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adsrch, .adseg",
    page: "#main search label, #main [role=radiogroup]",
  });
const listData = (scene: string) =>
  rule(scene, "the rows are the mocked API's data (names, amounts, times, how many), not the board's demo", {
    board: ".qtw tbody, .adcnt, .adtabs em",
    page: "#main tbody, #main search [role=status], #main [role=tablist] em",
  });
const keptToolbar = (scene: string) =>
  rule(scene, "docs/frontend.md:46: the list keeps its search and its filter, which the board's page does not draw", {
    page: "#main search",
  });
const headers = (scene: string, basis: string) => rule(scene, basis, { board: ".qtw thead", page: "#main thead" });

const carried: Ruling[] = [
  ...["admin order-batches", "admin order-refunds", "admin payment-discrepancies", "admin audit", "admin calls"].map(
    listData,
  ),
  ...["admin order-batches", "admin audit", "admin calls"].map(toolbarEdges),
  ...["admin order-refunds", "admin payment-discrepancies"].map(keptToolbar),
  headers(
    "admin order-batches",
    "PaidBatch (api/admin.yaml:PaidBatch) carries no remaining amount, expiry or gift and code kinds: 还剩, 来源 and 过期 are left out",
  ),
  headers(
    "admin calls",
    "AdminCallSummary carries no line, first-token time or token counts (api/admin.yaml:AdminCallSummary): 线路, 首字 and token are left out, and 插件 and 耗时 are the contract's",
  ),
  headers(
    "admin audit",
    "AuditEntry's detail is untyped (api/admin.yaml:AuditEntry): there is no 变更 column, and the actor's ID is shown under its kind",
  ),
  rule(
    "admin calls",
    "the figures are the dashboard's request over the last 24 hours (docs/frontend.md:48), not the board's today against yesterday",
    { board: ".adkpi", page: "#main section[aria-label]" },
  ),
  rule("admin calls", "the time is when this page read the list, not the board's 13:58", {
    board: ".adfresh",
    page: "#main [data-page-head] > div:last-child",
  }),
  rule(
    "admin calls",
    "the call log's retention is the gateway setting's, read by a session that may and not by the mocked API",
    { board: ".adtfoot" },
  ),
  toolbarEdges("admin alert-events"),
  rule(
    "admin alert-events",
    "the alerts are the mocked API's; AlertEvent (api/admin.yaml:9119) carries no reading or rule, so 当时的值 and 规则 are not columns",
    { board: ".adtc, .adcnt, .adtabs em", page: "#main table, #main search [role=status], #main [role=tablist] em" },
  ),
  rule("admin monitor", "when the summary was read is this computer's clock", {
    board: ".adfresh",
    page: "#main [data-page-head] > div:nth-child(2) > div:first-child > :not([role=radiogroup])",
  }),
  rule("admin monitor", "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adseg",
    page: "#main [role=radiogroup]",
  }),
  rule("admin monitor", "the count of open alerts is the mocked list's", {
    board: ".adtabs em",
    page: "#main [role=tablist] em",
  }),
  rule(
    "admin monitor",
    "every card is the mocked monitor summary (score and reasons, figures, charts, lines, causes, balances); their layout is as the board's (docs/frontend.md 后台告警)",
    { board: ".qcard", page: "#main .qcard" },
  ),
];

export const adminListsRulings: Ruling[] = [...roles, ...plans, ...carried];
