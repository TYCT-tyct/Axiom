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

const toolbarEdges = (scene: string) =>
  rule(scene, "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adsrch, .adseg",
    page: "#main search label, #main [role=radiogroup]",
  });
// A list's cells in one column, on each side.
const cells = (n: number) => ({ board: `.qtw tbody td:nth-child(${n})`, page: `#main tbody td:nth-child(${n})` });
const shortIds =
  "the contract's IDs are UUIDs and TypeIDs, which a list writes by their last eight characters (orders/states.ts shortId), where the board writes b0931";
const accountIds = (schema: string) =>
  `${schema} names the account by its ID only (api/admin.yaml ${schema}), so the list writes the ID where the board writes the account's name`;
const waitingCounts = (scene: string) =>
  rule(scene, "the waiting counts are the mocked queues' (docs/frontend.md:40): the scene's data is this tab's", {
    board: ".adtabs em",
    page: "#main [role=tablist] em",
  });
// The refunds' and the differences' lists keep their search and filter (docs/frontend.md:46), in the page head's actions
// where the board has none, so the rows start where the board's do.
const headToolbar = (scene: string) =>
  rule(
    scene,
    "docs/frontend.md:46: the list keeps its search and its filter, in the page head where the board draws none",
    {
      page: "#main [data-page-head] > div:last-child",
    },
  );

const orders: Ruling[] = [
  rule(
    "admin order-batches",
    "PaidBatch (api/admin.yaml PaidBatch) carries no remaining amount or kind: 还剩 and 来源 are left out",
    { board: ".qtw tr > :is(:nth-child(4), :nth-child(5))" },
    { omitted: true },
  ),
  rule(
    "admin order-batches",
    "docs/frontend.md:46: the list holds the paid batches only, so the board's gift and code batches are not rows",
    { board: ".qtw tbody tr:is(:nth-child(4), :nth-child(6))" },
    { omitted: true },
  ),
  rule("admin order-batches", shortIds, cells(1), { columns: true }),
  rule("admin order-batches", accountIds("PaidBatch"), cells(2)),
  rule(
    "admin order-batches",
    "an amount is written with the money format's two decimals (format.ts money), where the board writes ¥5,000",
    cells(3),
  ),
  rule("admin order-batches", `an online batch comes from its order: ${shortIds}`, cells(4)),
  rule(
    "admin order-batches",
    "kept product feature: when the batch was paid (PaidBatch created_at), in the place of the board's 过期, which PaidBatch does not carry",
    { board: ".qtw tr > :nth-child(7)", page: "#main tr > :nth-child(5)" },
  ),
  rule(
    "admin order-batches",
    "docs/frontend.md:46: the list holds the paid batches only, so its filter is 在线订单 and 线下 and it counts the paid ones, where the board filters 充值, 赠送 and 兑换码",
    { board: ".adseg, .adcnt", page: "#main search [role=radiogroup], #main search [role=status]" },
  ),
  rule(
    "admin order-batches",
    "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line",
    {
      board: ".adsrch",
      page: "#main search label",
    },
  ),
  waitingCounts("admin order-batches"),
  rule("admin order-refunds", shortIds, cells(1), { columns: true }),
  rule("admin order-refunds", accountIds("PaymentRefund"), cells(2)),
  rule(
    "admin order-refunds",
    "kept product feature: the cash a refund returns (PaymentRefund amount), under what it asks for, which moves that up a line; its order and channel are under the refund, in the IDs' ruling",
    cells(3),
  ),
  rule(
    "admin order-refunds",
    "PaymentRefund names who asked by a user ID only (api/admin.yaml PaymentRefund requested_by), so 申请 is the time without the board's name",
    cells(5),
  ),
  rule(
    "admin order-refunds",
    "a refused refund is PaymentRefundState failed, which the list marks in the bad tone (orders/states.ts refundTone), where the board's 已拒绝 is grey",
    { board: ".qtw tbody tr:nth-child(3) td:nth-child(6)", page: "#main tbody tr:nth-child(3) td:nth-child(6)" },
  ),
  headToolbar("admin order-refunds"),
  rule(
    "admin payment-discrepancies",
    "PaymentDiscrepancy's amounts are in its untyped detail with no currency (api/admin.yaml PaymentDiscrepancy), so 金额 is the drawer's",
    {
      board: ".qtw tr > :nth-child(5)",
    },
    { omitted: true },
  ),
  rule(
    "admin payment-discrepancies",
    shortIds,
    {
      board: ".qtw tbody td:is(:nth-child(1), :nth-child(2))",
      page: "#main tbody td:is(:nth-child(1), :nth-child(2))",
    },
    { columns: true },
  ),
  rule("admin payment-discrepancies", accountIds("PaymentDiscrepancy"), cells(3)),
  rule(
    "admin payment-discrepancies",
    "a difference's kind is the payments module's code in its own words (orders/discrepancy-kinds.ts), where the board writes 已付款，额度没有入账",
    { board: ".qtw tbody tr:first-child td:nth-child(4)", page: "#main tbody tr:first-child td:nth-child(4)" },
  ),
  waitingCounts("admin payment-discrepancies"),
  headToolbar("admin payment-discrepancies"),
];

const alerts: Ruling[] = [
  rule(
    "admin alert-events",
    "AlertEvent carries no reading or rule (api/admin.yaml AlertEvent), so 当时的值 and 规则 are not columns",
    { board: ".qtw tr > :is(:nth-child(2), :nth-child(3))" },
    { omitted: true },
  ),
  rule(
    "admin alert-events",
    "an alert's sentence is its kind's (dashboard todo.alerts), where the board writes the reading into the title",
    { board: ".qtw tbody .qkn > b", page: "#main tbody [class*='_name_']" },
    { columns: true },
  ),
  rule(
    "admin alert-events",
    "the line under an alert is the event's key (AlertEvent key), where the board names the object in its words",
    { board: ".qtw tbody .qkn > span", page: "#main tbody [class*='_sub_']" },
  ),
  rule("admin alert-events", "when the list was read is this computer's clock", {
    board: ".adfresh",
    page: "#main [data-page-head] > div:last-child > div > :first-child",
  }),
  rule(
    "admin alert-events",
    "docs/frontend.md:275: a list writes a time under an hour old as 17 分钟前, where the board writes 11-23 13:41",
    { board: ".qtw tbody tr:first-child td:nth-child(4)", page: "#main tbody tr:first-child td:nth-child(2)" },
  ),
  toolbarEdges("admin alert-events"),
];

const audit: Ruling[] = [
  rule(
    "admin audit",
    "AuditEntry's detail is untyped (api/admin.yaml AuditEntry), so 变更 is the drawer's, not a column",
    { board: ".qtw tr > :nth-child(5)" },
    { omitted: true },
  ),
  rule(
    "admin audit",
    "AuditEntry names who made a change by kind and ID only (api/admin.yaml AuditEntry actor_kind, actor_id), so the list writes 人 or 运营 agent and the ID where the board draws an avatar and a name",
    cells(2),
    { columns: true },
  ),
  rule(
    "admin audit",
    "an action's words are the backend action's (locales/zh/audit-events.ts), where the board names some in its own words (停用端点, 提出售价变更, 修改站点与品牌)",
    {
      board:
        ".qtw tbody tr:is(:nth-child(3), :nth-child(4), :nth-child(5), :nth-child(7), :nth-child(8), :nth-child(9), :nth-child(n+12)) td:nth-child(3)",
      page: "#main tbody tr:is(:nth-child(3), :nth-child(4), :nth-child(5), :nth-child(7), :nth-child(8), :nth-child(9), :nth-child(n+12)) td:nth-child(3)",
    },
  ),
  rule(
    "admin audit",
    "docs/frontend.md:275: a list writes a time under an hour old as 38 分钟前, where the board writes 11-23 13:20",
    { board: ".qtw tbody tr:first-child td:first-child", page: "#main tbody tr:first-child td:first-child" },
  ),
  rule(
    "admin audit",
    "docs/frontend.md:48: the log keeps its 更多条件 for the exact conditions, at the toolbar's end, so its count sits left of it",
    { board: ".adcnt", page: "#main search button[aria-expanded], #main search [role=status]" },
  ),
  toolbarEdges("admin audit"),
];

const calls: Ruling[] = [
  rule(
    "admin calls",
    "AdminCallSummary carries no token counts (api/admin.yaml AdminCallSummary), so token，入 / 出 is not a column",
    { board: ".qtw tr > :nth-child(7)" },
    { omitted: true },
  ),
  rule(
    "admin calls",
    "docs/frontend.md:275: a list writes a time under an hour old as 刚刚 or 8 分钟前, where the board writes 13:58:41",
    cells(1),
    { columns: true },
  ),
  rule("admin calls", "the request ID keeps its copy button (Id), which the board's list does not draw", cells(2)),
  rule("admin calls", accountIds("AdminCallSummary"), cells(3)),
  rule(
    "admin calls",
    "a model's colour is the model library's, which the call summary does not carry, so the list writes the model's name without the board's dot",
    cells(4),
  ),
  rule(
    "admin calls",
    "AdminCallSummary has no line (api/admin.yaml AdminCallSummary): the plugins the call used stand in its place",
    { board: ".qtw tr > :nth-child(5)", page: "#main tr > :nth-child(5)" },
  ),
  rule(
    "admin calls",
    "AdminCallSummary has how long a call took, not its first token (latency_ms): 耗时 stands in 首字's place",
    { board: ".qtw tr > :nth-child(6)", page: "#main tr > :nth-child(6)" },
  ),
  rule(
    "admin calls",
    "AdminCallStatus is ok or error (api/admin.yaml AdminCallStatus), so a call that succeeded on another line is 成功 and a limited one 失败, and the segment has 全部, 成功 and 失败",
    {
      board: ".qtw tbody tr:is(:nth-child(3), :nth-child(10)) td:last-child, .adseg",
      page: "#main tbody tr:is(:nth-child(3), :nth-child(10)) td:last-child, #main search [role=radiogroup]",
    },
  ),
  rule(
    "admin calls",
    "the figures are the dashboard's request over the last 24 hours (docs/frontend.md:48), not the board's today against yesterday",
    { board: ".adkpi", page: "#main [data-page-head] + *" },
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
  rule(
    "admin calls",
    "docs/frontend.md:48: the log keeps its 更多条件 for the exact conditions, at the toolbar's end, so its count sits left of it",
    { board: ".adcnt", page: "#main search button[aria-expanded], #main search [role=status]" },
  ),
  rule("admin calls", "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adsrch",
    page: "#main search label",
  }),
];

// The monitor's frame: when the summary was read, and its window's segment.
const figures = "#main section[aria-label='这段时间的六个数']";
const monitor: Ruling[] = [
  rule(
    "admin monitor",
    "the requests a minute are the window's average (monitor.ts perMinute), where the board shows the last minute's",
    { board: ".adk6 > :first-child .qbig", page: `${figures} > :first-child b` },
  ),
  rule(
    "admin monitor",
    "the window's tokens count each prompt once with its cached tokens, and the output (OperationsMonitor tokens), so the note names the cache",
    { board: ".adk6 > :nth-child(2) em", page: `${figures} > :nth-child(2) em` },
  ),
  rule(
    "admin monitor",
    "the chart component draws three gridlines on a round step and names every tenth minute (chart.tsx), where the board draws four at 25 and names every fifteenth",
    { board: ".adchart > :not(.qch)", page: "#main section:has(> figure) > figure" },
  ),
  rule("admin monitor", "when the summary was read is this computer's clock", {
    board: ".adfresh",
    page: "#main [data-page-head] > div:nth-child(2) > div:first-child > :not([role=radiogroup])",
  }),
  rule("admin monitor", "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adseg",
    page: "#main [role=radiogroup]",
  }),
];

export const adminListsRulings: Ruling[] = [
  rule(
    "admin approvals",
    "api-missing: OperationsCredential reports validity and last_used_at. No API reports whether the operations agent is running or stopped.",
    { board: ".adagb .qsd", page: "main a[href$='/settings/agent'] time" },
  ),
  ...roles,
  ...plans,
  ...orders,
  ...alerts,
  ...audit,
  ...calls,
  ...monitor,
];
