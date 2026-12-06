import type { Ruling } from "./rulings.ts";

// The admin's settings pages (system settings, routing defaults, the plugins' settings, the pricing policy) against the
// AxAdmin boards (web/e2e/design-admin.ts). Their rows hold the board's own saved values (design-admin-data-settings.ts),
// so a ruling here names only what the product does otherwise on purpose, with its basis.

// Form controls are edged in the control's own 1px line, where the boards draw a lighter 0.5px one (docs/frontend.md
// 「对比度令牌」, --ctl-line): only the edges are excused, so the values inside the boxes are compared.
const fieldEdges = (scene: string): Ruling => ({
  scene,
  basis: "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line",
  board: { selector: ".adrow .adinp, .adrow .adpick, .adrow .adchips" },
  page: {
    selector:
      "#main .qrc label:has(> input:not([type=radio])), #main .qrc label:has(> select), #main .qrc div:has(> input[aria-label])",
  },
  edges: true,
});

const fieldScenes = [
  "admin pricing-policy",
  "admin routing-defaults",
  "admin plugins-file",
  "admin settings-sign-in",
  "admin settings-registration",
  "admin settings-limits",
  "admin settings-payments",
  "admin settings-mail",
];

// The scenes whose page has the settings' side column.
const railScenes = [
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

// 最近的修改 is the mocked audit log's, which has no change of these pages, and says so with its window
// (docs/frontend.md:49: the last 3 within 30 days, 「30 天内没有人改过」), where the board lists its demo's or says 最近没有人改过.
const recent = (scene: string): Ruling => ({
  scene,
  basis:
    "docs/frontend.md:49: 最近的修改 is the audit log's last 3 within 30 days; the mocked log has none of this page",
  // Only a computer has the column; elsewhere the selector falls back to the document's head, which has no box.
  board: { selector: ".adrail section:last-of-type > :not(h3), head" },
  page: { selector: "[data-admin] aside section:last-of-type > :not(h3), head" },
});

// A group of settings: its levels' sentence says only what the backend does (docs/frontend.md:49), in other words than
// the board's, and the board's second sentence, what the levels would have done to recent traffic, needs a number the
// backend does not give, so it is not drawn and what follows closes up.
const presetScenes = [
  "admin settings-registration",
  "admin settings-limits",
  "admin alert-configuration",
  "admin settings-agent",
];
const presetWords = (scene: string): Ruling[] => [
  {
    scene,
    basis: "docs/frontend.md:49: a group's sentence says only what the backend does, naming the function in its words",
    board: { selector: ".adpsum" },
    page: { selector: "#main p[class*=sentence]" },
  },
  {
    scene,
    basis:
      "docs/frontend.md:49: the second sentence, what recent traffic would have met, needs the backend's numbers and is not drawn",
    board: { selector: ".adpimp" },
    omitted: true,
  },
];

const rule = (scene: string, basis: string, where: Omit<Ruling, "scene" | "basis">): Ruling => ({
  scene,
  basis,
  ...where,
});

export const adminSettingsRulings: Ruling[] = [
  ...fieldScenes.map(fieldEdges),
  ...railScenes.map(recent),
  ...presetScenes.flatMap(presetWords),
  rule(
    "admin settings-mail",
    "the product's own last row: where the settings in force come from (MailSettings.source), which the board has no row for",
    { page: { selector: "#main section .qrow:last-child" } },
  ),
  rule(
    "admin settings-payments",
    "the amounts are in the site's currency, the mocked account's USD, which a field writes as its code where the board writes ¥",
    {
      board: { selector: "section.adcard:first-of-type > .adrow:nth-child(n+3):nth-child(-n+4) .adinp" },
      page: { selector: "#main section:first-of-type > .qrow:nth-child(n+3):nth-child(-n+4) label" },
    },
  ),
  rule(
    "admin settings-payments",
    "the board says users see the merchants in this order; the order picks the merchant for a method (internal/payments/choose.go:36), which users do not see",
    { board: { selector: ".adcard:nth-of-type(2) .qch p" }, omitted: true },
  ),
  rule(
    "admin settings-payments",
    "a merchant's last callback is not read: Merchant (api/admin.yaml:8822) has no such field",
    { board: { selector: ".adcard:nth-of-type(2) .admeta" }, omitted: true },
  ),
  rule(
    "admin settings-limits",
    "the board's group has 新账户第一天最多新建, which no field holds (KeyLimits, api/admin.yaml:11148): three rows, not four",
    { board: { selector: ".adpmore em" }, page: { selector: "#main button[aria-expanded] em" } },
  ),
  rule(
    "admin settings-limits",
    "docs/frontend.md:49: a group whose API gives no defaults (每个账户的默认上限) has no 推荐, so its levels stand at 自定义",
    { board: { selector: ".adpseg" }, page: { selector: "#main [role=radiogroup]" } },
  ),
  rule(
    "admin alert-configuration",
    "a rule's condition is not a field of AlertRule (api/admin.yaml:9048): the row says its threshold and duration",
    {
      board: { selector: ".adcard:first-of-type .adrow .qrl > span:not(.admeta)" },
      page: { selector: "#main section:first-of-type .qrl > span[class*=detail]" },
    },
  ),
  rule("admin alert-configuration", "a rule has no switch: AlertRule (api/admin.yaml:9048) has no enabled field", {
    board: { selector: ".adcard:first-of-type .adrow .qrc" },
  }),
  rule(
    "admin alert-configuration",
    "the product's 编辑规则与渠道 edits the whole configuration, which the board has no place for (a kept feature)",
    { page: { selector: "#main section:first-of-type [class*=_actions_]" } },
  ),
  rule(
    "admin alert-configuration",
    "a channel's last delivery is not read: AlertChannel (api/admin.yaml:9060) has no such field",
    { board: { selector: ".adcard:nth-of-type(2) .admeta" }, omitted: true },
  ),
  rule(
    "admin alert-configuration",
    "docs/frontend.md:49: 异常花费 has no 推荐, its API gives no defaults; the page also lists its supplier balance lines card",
    {
      board: { selector: ".adpseg, .adrail section:first-of-type" },
      page: { selector: "#main [role=radiogroup], [data-admin] aside section:first-of-type" },
    },
  ),
  rule(
    "admin plugins-web",
    "an engine's costs are decimal text in no currency (SearchEngine.cost_per_search, api/admin.yaml:8452), where the board writes $",
    { board: { selector: ".adrow .admeta" }, page: { selector: "#main .qrl > span[class*=meta]" } },
  ),
  rule(
    "admin settings-sign-in",
    "the third provider is LinuxDO, the product's (OAuthProvider, api/admin.yaml:10385), where the board has 微信",
    {
      board: { selector: "[data-prov=wechat] .qrl b" },
      page: { selector: "#main section:nth-of-type(2) .qrow:last-child .qrl b" },
    },
  ),
];
