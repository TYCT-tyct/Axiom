import type { Ruling } from "./rulings.ts";

// The admin's upstream, routing, pricing, plugin and monitor pages against the AxAdmin boards (web/e2e/design-admin.ts).
// What each page shows of the API is the mocked API's, not the board's demo data; a ruling below names what the board
// draws that no operation of api/admin.yaml can fill, or what the product keeps that the board has no place for.
export const supplyScenes = [
  "admin suppliers",
  "admin upstream-keys",
  "admin supplier",
  "admin routing-models",
  "admin routing-presets",
  "admin routing-sources",
  "admin pricing",
  "admin pricing-rules",
  "admin exchange-rates",
  "admin plugins",
  "admin monitor",
];

const tableData = {
  board: ".adtc, .adcnt, .adtabs em",
  page: "#main table, #main search [role=status], #main [role=tablist] em",
};
const strip = { board: ".adkpi", page: "#main section[aria-label]" };
const head = { board: ".qpa", page: "#main [data-page-head] > div:nth-child(2)" };

const rule = (scene: string, basis: string, where: { board?: string; page?: string }): Ruling => ({
  scene,
  basis,
  ...(where.board ? { board: { selector: where.board } } : {}),
  ...(where.page ? { page: { selector: where.page } } : {}),
});

// Form controls are edged in the control's own 1px line, where the boards draw a lighter 0.5px one (docs/frontend.md
// 「对比度令牌」, --ctl-line).
const edges = (scene: string): Ruling =>
  rule(scene, "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adsrch, .adseg",
    page: "#main search label, #main [role=radiogroup]",
  });

const upstreamAccounts =
  "the rows and figures are the mocked API's accounts; the board's per-account avatar, tags, 本月花费 and 24-hour line, and the RMB balance, have no operation to come from (docs/frontend.md:43 待定)";

export const adminSupplyRulings: Ruling[] = [
  ...["admin suppliers", "admin upstream-keys", "admin routing-presets", "admin plugins"].map(edges),
  rule("admin suppliers", upstreamAccounts, strip),
  rule("admin suppliers", upstreamAccounts, tableData),
  rule("admin upstream-keys", "the keys and their figures are the mocked API's", strip),
  rule("admin upstream-keys", "the keys are the mocked API's credentials", tableData),
  rule(
    "admin upstream-keys",
    "添加 Key needs an upstream account chosen first; the product binds a key from the account's own page, so the head keeps 全部同步 and 添加上游账号 (docs/frontend.md:43)",
    head,
  ),
  rule(
    "admin supplier",
    "the figures are the mocked account's; 本月花费 has no operation (docs/frontend.md:43 待定)",
    strip,
  ),
  rule(
    "admin supplier",
    "the groups are the mocked account's; 分区 and each group's 参考成本 are not offered (docs/frontend.md:43)",
    { board: ".adtc", page: "#main table" },
  ),
  rule(
    "admin supplier",
    "the page keeps its 上游 back button, which the board has no place for, and 同步 uses the status glyph (the glyph set has no sync icon)",
    head,
  ),
  rule("admin supplier", "the account's name, status and address are the mocked supplier's", {
    board: ".qpht",
    page: "#main [data-page-head] > div:first-child",
  }),
  rule(
    "admin supplier",
    "the board's 请求设置 tab (header and parameter overrides, proxy) has no operation: Supplier in api/admin.yaml carries none",
    { board: ".adtabs", page: "#main [role=tablist]" },
  ),
  rule(
    "admin routing-models",
    "a route per model (第一梯队, 加权成本, 成功率) does not exist, routing is by preset (docs/frontend.md 后台路由); the product's rows and figures are the mocked models and their price previews",
    { board: ".adkpi, .adtc, .adcnt", page: "#main section[aria-label], #main table" },
  ),
  rule(
    "admin routing-presets",
    "the presets are the mocked API's; the product makes a preset in the layer its button names, where the board asks the layer in a dialog (docs/frontend.md 后台路由)",
    { board: ".adtool, .adtc, .qpa", page: "#main search, #main table" },
  ),
  rule(
    "admin routing-sources",
    "the classes are the mocked API's; the board's 线路 column has no operation (no endpoint says which class it was recognised as)",
    { board: ".adtc", page: "#main table" },
  ),
  rule(
    "admin pricing",
    "the rows are the mocked publications, costs and margins; PricePublication has no reason, so 变动原因 is not a column (api/admin.yaml PricePublication), and the model's colour dot is the model library's",
    tableData,
  ),
  rule("admin pricing", "the count of waiting prices is the mocked list's", head),
  rule(
    "admin pricing-rules",
    "the rules are the mocked API's; a rule has no name and its limits are not applied (api/admin.yaml PricingConstraints), so 规则 and 底线 are not columns",
    tableData,
  ),
  rule(
    "admin pricing-rules",
    "the preview of the stored rules is kept (docs/frontend.md 后台定价); the board has no place for it",
    { page: "#main section[aria-labelledby]" },
  ),
  rule(
    "admin exchange-rates",
    "the pairs are the mocked API's; the board's line of the last ten versions is not drawn because a rate is an exact fraction",
    { board: ".adfx", page: "#main section[aria-labelledby]" },
  ),
  rule(
    "admin plugins",
    "the figures are the mocked plugin statistics; the board's icon tile has no place in a card head",
    { board: ".adplug", page: "#main section[aria-labelledby]" },
  ),
  rule("admin plugins", "when the figures were read is this computer's clock", {
    board: ".adfresh",
    page: "#main [data-page-head] > div:nth-child(2)",
  }),
  rule(
    "admin plugins",
    "the requests are the mocked calls; the list API filters by one plugin, so a plugin switch sits beside 全部 and 失败 (docs/frontend.md 插件)",
    { board: ".adplt, .adcnt", page: "#main table, #main search [role=status]" },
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
