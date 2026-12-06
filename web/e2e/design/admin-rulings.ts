import { adminSupplyRulings, supplyScenes } from "./admin-supply-rulings.ts";
import type { Ruling } from "./rulings.ts";

// The admin's frame (web/e2e/design-admin.ts), at every width: what in it is the API's data or this computer's, not the
// board's demo. A page's scene compares the page, so it excuses the same frame the same way.
const counts: Omit<Ruling, "scene"> = {
  basis:
    "the waiting counts are the mocked queues' (docs/frontend.md:40), and a phone's bar under its entries is the device's safe area (env(safe-area-inset-bottom)), where the board draws an iPhone's 30px",
  board: { selector: ".adnb, .adtb, .otabs" },
  page: { selector: "[data-admin] nav [role=img], [data-admin] nav[data-shell=tabs]" },
};
const account: Omit<Ruling, "scene"> = {
  basis:
    "the account is the session's, and the palette's keys are named as this computer names them, Ctrl K off a Mac (admin-shell.tsx searchKeys)",
  board: { selector: ".qgav, .gsr kbd" },
  page: { selector: "[data-admin] header button[aria-label='我的账号'], [data-admin] header kbd" },
};
const adminFrame = (scene: string): Ruling[] => [counts, account].map((ruling) => ({ scene, ...ruling }));

// The settings pages swap the sidebar for the settings' own, which has no counts, and the breadcrumb is 管理后台 and the
// page (docs/frontend.md:41), where the board adds 系统设置 between them.
const settingsFrame = (scene: string): Ruling[] => [
  { scene, ...account },
  {
    scene,
    basis: "docs/frontend.md:41: the breadcrumb is 管理后台 / the page; the board adds 系统设置 between them",
    board: { selector: ".adbc" },
    page: { selector: "[data-admin] header nav[aria-label], [data-admin] header [class*='_title_']" },
  },
  {
    scene,
    basis:
      "docs/frontend.md:49: 主题 is not built, so the settings sidebar has no such entry and what follows closes up",
    // On a phone the board has no settings sidebar, so the selector falls back to the board's own style sheet, which draws nothing.
    board: { selector: "nav[aria-label='设置导航'] .qnvg:nth-child(2) a:nth-of-type(2), style" },
    omitted: true,
  },
  {
    scene,
    basis:
      "the board's sliding selection block stays where the current row was before the omitted 主题 row closed up, so the page's own current row is blanked with it",
    board: { selector: ".axsel, .adtb" },
    page: {
      selector: "[data-admin] nav[aria-label='设置导航'] [aria-current='page'], [data-admin] nav[data-shell=tabs]",
    },
  },
];

// A level's segmented control is edged on its thumb in --ctl-line, where the board's thumb is a raised white pill.
const levelThumb = (scene: string): Ruling => ({
  scene,
  basis:
    "docs/frontend.md:198,208: a component's boundary is at least 3:1 against what it sits on, so the selected thumb is outlined",
  board: { selector: ".qseg > i" },
  page: { selector: "[role=radiogroup] > i" },
});

// Form controls are edged in the control's own 1px line, where the boards draw a lighter 0.5px one (docs/frontend.md
// 「对比度令牌」, --ctl-line).
const controlEdges = (scene: string, board: string, page: string): Ruling => ({
  scene,
  basis: "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line",
  board: { selector: board },
  page: { selector: page },
});

// The sign-in card's words that are the product's, not the board's: the build's version under the card, a lockout the
// page cannot know before a session (docs/frontend.md:40), the authenticator's issuer and the console's own sentence for
// signing in as someone else (packages/ui/src/locales/zh.ts auth.mfa).
const authCard = (scene: string): Ruling[] => [
  controlEdges(scene, ".adinp", "#main label:has(> input), #main input"),
  {
    scene,
    basis: "docs/frontend.md:277: a signed-out page has the theme and language switches in its top corner",
    page: { selector: "body header" },
  },
  {
    scene,
    basis: "the version is the build's stamp (__AXIOM_VERSION__), not the board's 1.8.2",
    board: { selector: ".adauf" },
    page: { selector: "#main > p" },
  },
];

// A list page's rows are the mocked API's, not the board's demo: what they say, how many there are, and the tabs' counts of
// what is waiting (the mocked queues', docs/frontend.md:40). The columns' headers, the toolbar and the card are compared.
const listData = (scene: string): Ruling[] => [
  {
    scene,
    basis: "the rows are the mocked API's data (names, amounts, times, how many), not the board's demo",
    board: { selector: ".qtw tbody, .adcnt, .adtabs em" },
    page: { selector: "#main tbody, #main search [role=status], #main [role=tablist] em" },
  },
];

// A board with a toolbar (a box and a segment) draws them in the 0.5px line, the page in the control's own.
const toolbar = (scene: string): Ruling =>
  controlEdges(scene, ".adsrch, .adseg", "#main search label, #main [role=radiogroup]");

// A list whose board has no toolbar: the page keeps the box and the filter it has (docs/frontend.md:46), the product's own.
const keptToolbar = (scene: string): Ruling => ({
  scene,
  basis: "docs/frontend.md:46: the list keeps its search and its filter, which the board's page does not draw",
  page: { selector: "#main search" },
});

const listScenes = [
  "admin order-batches",
  "admin order-refunds",
  "admin payment-discrepancies",
  "admin audit",
  "admin calls",
  "admin models",
  "admin model-authors",
];

const planCards = (scene: string): Ruling[] => [
  {
    scene,
    basis:
      "a plan's on-sale state is changed in its edit dialog, which asks for the reason (ChangeDialog); the card shows the state, not a switch that would change it unasked",
    board: { selector: ".adplan .qch > :last-child" },
    page: { selector: "#main .qch > :last-child" },
  },
  {
    scene,
    basis:
      "the price, quota, holders and share are the mocked plans' and summary's; 用完之后 is not a field of SubscriptionPlan (api/admin.yaml:11431), and the share bar is as wide as its 110px default",
    board: { selector: ".adplan > :not(.qch):not(.adplf)" },
    page: { selector: "#main .qcard > :not(.qch):not(button)" },
  },
  {
    scene,
    basis: "docs/frontend.md:46: the list of plans keeps its 仅启用/含已停用 filter, beside the page's button",
    page: { selector: "#main [role=radiogroup]" },
  },
];

const tiersTab = (scene: string): Ruling => ({
  scene,
  basis: "docs/frontend.md:46: the 等级 tab is a feature of the product the board lacks",
  page: { selector: "#main [role=tablist] > :nth-child(4)" },
});

// The columns the API cannot fill are left out of a table, so its headers are not the board's.
const headers = (scene: string, basis: string): Ruling => ({
  scene,
  basis,
  board: { selector: ".qtw thead" },
  page: { selector: "#main thead" },
});

// The board tints each person's or account's avatar with one of its five demo colours; the API has no colour for either,
// so the product's avatar is the accent wash.
const avatarTint = (scene: string): Ruling => ({
  scene,
  basis: "the board's avatar colour is its demo's choice per row; the API has none, so every avatar is the accent wash",
  board: { selector: ".qtw tbody .qav" },
  page: { selector: "#main tbody .qav" },
});

// A name is data: its characters outside the admin's own words are not in the Axiom CJK Admin subset, and Chinese at 500
// is drawn at 400, until the coverage crawl (docs/frontend.md:189). Only the glyphs are excused, each where the board's is.
const nameGlyphs = (scene: string): Ruling => ({
  scene,
  basis:
    "docs/frontend.md:189: a name's Chinese outside the admin's own words is not in its subset, and 500 is drawn at 400",
  board: { selector: ".qtw tbody .qkn > b" },
  page: { selector: "#main tbody [class*='_name_']" },
  glyphs: true,
});

const pageRulings: Ruling[] = [
  avatarTint("admin user-roles"),
  nameGlyphs("admin user-roles"),
  {
    scene: "admin user-roles",
    basis:
      "docs/frontend.md:275: a list writes a time older than an hour as 11-23 10:02, where the board writes 今天 10:02",
    board: { selector: ".qtw tbody tr:nth-child(3) > :nth-child(3)" },
    page: { selector: "#main tbody tr:nth-child(3) > :nth-child(3)" },
  },
  {
    scene: "admin user-roles",
    basis:
      "docs/frontend.md:46: the roles are the built-in ones of the accounts migration, and the viewer does not read the audit log, so it is 只读, not 只读审计",
    board: { selector: ".qtw tbody tr:nth-child(3) > :nth-child(2)" },
    page: { selector: "#main tbody tr:nth-child(3) > :nth-child(2)" },
  },
  {
    scene: "admin user-accounts",
    basis:
      "AccountSummary carries no subscription (api/admin.yaml AccountSummary), so the line under a name is its kind without the board's 团队月包",
    board: { selector: ".qtw tbody tr:is(:nth-child(-n+3), :nth-child(5)) .qkn > span" },
    page: { selector: "#main tbody tr:is(:nth-child(-n+3), :nth-child(5)) [class*='_sub_']" },
  },
  {
    scene: "admin user-accounts",
    basis:
      "no rule says when a balance is low (AccountSummary has the balance only), so the product does not tag an account 余额偏低",
    // The tag stands a pixel taller than the name's line, so the lines under it sit half a pixel lower on the board.
    board: { selector: ".qtw tbody tr:nth-child(6) .qkn" },
    page: { selector: "#main tbody tr:nth-child(6) [class*='_lines_']" },
  },
  avatarTint("admin users"),
  avatarTint("admin user-accounts"),
  nameGlyphs("admin users"),
  nameGlyphs("admin user-accounts"),
  {
    scene: "admin users",
    basis:
      "docs/frontend.md:275: a list writes a time older than an hour as 11-23 12:57, where the board writes 1 小时前, 32 天前, 今天 10:02 and 昨天",
    board: { selector: ".qtw tbody tr:is(:nth-child(3), :nth-child(n+5)) > :nth-child(6)" },
    page: { selector: "#main tbody tr:is(:nth-child(3), :nth-child(n+5)) > :nth-child(6)" },
  },
  {
    scene: "admin users",
    basis:
      "docs/frontend.md:46: the roles are the built-in ones of the accounts migration, and the viewer does not read the audit log, so it is 只读, not 只读审计",
    board: { selector: ".qtw tbody tr:nth-child(6) > :nth-child(7)" },
    page: { selector: "#main tbody tr:nth-child(6) > :nth-child(7)" },
  },
  {
    scene: "admin users",
    basis:
      "UserSummary names the user's own account by its ID only (api/admin.yaml UserSummary), where the board writes the name of the team the person is in",
    board: { selector: ".qtw tr > :nth-child(3)" },
    page: { selector: "#main tr > :nth-child(3)" },
    columns: true,
  },
  tiersTab("admin users"),
  tiersTab("admin user-accounts"),
  tiersTab("admin user-roles"),
  {
    scene: "admin user-roles",
    basis:
      "a new grant is made by the operator on the command line: setPlatformGrant only restores a grant that existed (api/admin.yaml:3947), so there is no 授予角色",
    board: { selector: ".qph [data-act=grantEdit]" },
  },
  {
    scene: "admin user-roles",
    basis:
      "the matrix lists what the built-in roles hold in the accounts baseline migration (users/role-matrix.tsx), not the board's merged rows; the viewer role does not read the audit log, so it is 只读, not 只读审计",
    board: { selector: ".adtc:has(.admx2)" },
    page: { selector: "#main section:has(table[aria-label='每个角色能做什么'])" },
  },
  headers(
    "admin order-batches",
    "PaidBatch (api/admin.yaml:PaidBatch) carries no remaining amount, expiry or gift and code kinds: 还剩, 来源 and 过期 are left out",
  ),
  headers(
    "admin calls",
    "AdminCallSummary carries no line, first-token time or token counts (api/admin.yaml:AdminCallSummary): 线路, 首字 and token are left out, and 插件 and 耗时 are the contract's",
  ),
  headers(
    "admin models",
    "ModelSummary carries no context length, capabilities or price (api/admin.yaml:ModelSummary): 上下文, 能力 and 售价 are left out, and 状态 and 版本依据 are the product's",
  ),
  headers(
    "admin model-authors",
    "Author is a slug and a name (api/admin.yaml:Author): no model count, so no 模型 column",
  ),
  {
    scene: "admin audit",
    basis:
      "AuditEntry's detail is untyped (api/admin.yaml:AuditEntry): there is no 变更 column, and the actor's ID is shown under its kind",
    board: { selector: ".qtw thead" },
    page: { selector: "#main thead" },
  },
  {
    scene: "admin calls",
    basis:
      "the figures are the dashboard's request over the last 24 hours (docs/frontend.md:48), not the board's today against yesterday",
    board: { selector: ".adkpi" },
    page: { selector: "#main section[aria-label]" },
  },
  {
    scene: "admin calls",
    basis: "the time is when this page read the list, not the board's 13:58",
    board: { selector: ".adfresh" },
    page: { selector: "#main [data-page-head] > div:last-child" },
  },
  {
    scene: "admin calls",
    basis: "the call log's retention is the gateway setting's, read by a session that may and not by the mocked API",
    board: { selector: ".adtfoot" },
  },
  {
    scene: "admin models",
    basis:
      "docs/frontend.md:44: 从公开价目表导入 is the model library's, which shows when its backend is there, beside 新建模型",
    page: { selector: "#main [data-page-head] > div:last-child > :first-child" },
  },
];

// The routing and plugins tabs sit in the normal sidebar; the settings pages in the settings' own (design-admin.ts).
const tabScenes = ["admin routing-defaults", "admin plugins-web", "admin plugins-file"];
const settingsPages = [
  "admin legal-documents",
  "admin settings-sign-in",
  "admin settings-registration",
  "admin settings-limits",
  "admin rate-limits",
  "admin settings-payments",
  "admin settings-mail",
  "admin alert-configuration",
  "admin settings-agent",
];
const inputScenes = [
  "admin routing-defaults",
  "admin plugins-file",
  "admin settings-sign-in",
  "admin settings-registration",
  "admin settings-limits",
  "admin settings-payments",
  "admin settings-mail",
];

export const adminRulings: Ruling[] = [
  ...pageRulings,
  ...[
    "admin pricing-policy",
    "admin alert-events",
    "admin users",
    "admin user-accounts",
    "admin user-roles",
    "admin subscription-plans",
    ...listScenes,
    ...supplyScenes,
    ...tabScenes,
  ].flatMap(adminFrame),
  ...planCards("admin subscription-plans"),
  ...listScenes.flatMap(listData),
  ...["admin users", "admin user-accounts", "admin order-batches", "admin audit", "admin calls", "admin models"].map(
    toolbar,
  ),
  ...["admin user-roles", "admin order-refunds", "admin payment-discrepancies"].map(keptToolbar),
  ...settingsPages.flatMap(settingsFrame),
  ...["admin settings-registration", "admin settings-limits", "admin alert-configuration", "admin settings-agent"].map(
    levelThumb,
  ),
  {
    scene: "admin routing-defaults",
    basis:
      "docs/domains/routing.md:10,71-74: a default binds only the keys made after it and a deeper layer's wins, which the rows' words say where the board says the preset is used when none is chosen",
    board: { selector: ".adscr .qcard:nth-of-type(1) .qrl" },
    page: { selector: "#main section:nth-of-type(1) .qrl" },
  },
  {
    scene: "admin routing-defaults",
    basis:
      "docs/domains/routing.md:82: suspending refuses calls on keys bound to a preset (503), where the board says requests fall back to the platform default; the row is named for all presets",
    board: { selector: ".adscr .qcard:nth-of-type(2) .qrl" },
    page: { selector: "#main section:nth-of-type(2) .qrl" },
  },
  {
    scene: "admin routing-defaults",
    basis:
      "docs/domains/routing.md:32: the limits record also holds a total per layer and the global budget, six rows the board does not draw",
    page: { selector: "#main section:nth-of-type(3) .qrow:nth-child(n+7)" },
  },
  ...inputScenes.map((scene) => controlEdges(scene, ".adrow .adinp, .adrow .adpick", "#main input, #main select")),
  controlEdges("admin pricing-policy", ".adrow .adinp", "#main input"),
  controlEdges("admin alert-events", ".adsrch, .adseg", "#main search label, #main [role=radiogroup]"),
  {
    scene: "admin alert-events",
    basis:
      "the alerts are the mocked API's; AlertEvent (api/admin.yaml:9119) carries no reading or rule, so 当时的值 and 规则 are not columns",
    board: { selector: ".adtc, .adcnt, .adtabs em" },
    page: { selector: "#main table, #main search [role=status], #main [role=tablist] em" },
  },
  ...authCard("admin sign-in"),
  {
    scene: "admin sign-in",
    basis:
      "docs/frontend.md:40: the card does not say after how many tries an email is locked, a site setting unknown before a session",
    board: { selector: ".adan" },
    page: { selector: "#main form + p" },
  },
  ...adminSupplyRulings,
  ...authCard("admin mfa"),
  {
    scene: "admin mfa",
    basis: "the authenticator lists Axiom (the TOTP issuer); 账户 is the console's word for signing in as someone else",
    board: { selector: ".adauc > p, .adal" },
    page: { selector: "#main > div > p, #main button[type=button]" },
  },
];
