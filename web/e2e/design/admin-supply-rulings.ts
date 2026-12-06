import type { Ruling } from "./rulings.ts";

// The admin's upstream, model, routing, pricing, plugin and monitor pages against the AxAdmin boards
// (web/e2e/design-admin.ts). The scenes hold the board's own demo data (design-admin-data-supply.ts); a ruling below
// names what the board draws that no operation of api/admin.yaml can fill, or what the product keeps that the board has
// no place for.
export const supplyScenes = [
  "admin suppliers",
  "admin upstream-keys",
  "admin supplier",
  "admin models",
  "admin model-authors",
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

type Region = { board?: string; page?: string };
const rule = (scene: string, basis: string, where: Region, more: Partial<Ruling> = {}): Ruling => ({
  scene,
  basis,
  ...(where.board ? { board: { selector: where.board } } : {}),
  ...(where.page ? { page: { selector: where.page } } : {}),
  ...more,
});

// A column of the board's table and the page's, at the same place: the board's table takes the page's widths.
const column = (scene: string, basis: string, board: number, page = board): Ruling =>
  rule(
    scene,
    basis,
    { board: `.qtw tr > :nth-child(${board})`, page: `#main tr > :nth-child(${page})` },
    { columns: true },
  );

// A column of the board's the API cannot fill, taken out of its table, which then takes the page's widths so the rest
// line up.
const omitted = (scene: string, basis: string, ...columns: number[]): Ruling =>
  rule(
    scene,
    basis,
    { board: columns.map((n) => `.qtw tr > :nth-child(${n})`).join(", ") },
    { omitted: true, columns: true },
  );

// Form controls are edged in the control's own 1px line, where the boards draw a lighter 0.5px one (docs/frontend.md
// 「对比度令牌」, --ctl-line).
const edges = (scene: string): Ruling =>
  rule(scene, "docs/frontend.md:201: controls are edged in --ctl-line, darker than the board's 0.5px line", {
    board: ".adsrch, .adseg",
    page: "#main search label, #main [role=radiogroup]",
  });

// A model's cell: the board gives each model a colour of its demo's, where the catalog has none (the page's square is the
// line colour the board draws a model without one in), and writes the model's name alone, where its slug is
// `<author>/<model>` (api/admin.yaml ModelSlug).
const modelBasis =
  "a model's slug is `<author>/<model>` (api/admin.yaml ModelSlug), where the board writes the name alone; the board's colour per model is its demo's, and the catalog has none";
const catalog: Ruling[] = [
  edges("admin models"),
  rule("admin models", "docs/frontend.md:44: 从公开价目表导入 is the model library's, beside 新建模型", {
    page: "#main [data-page-head] > div:last-child > :first-child",
  }),
  rule(
    "admin models",
    "docs/frontend.md:44: the author is a condition folded behind 更多条件, at the toolbar's end, so the count sits before it",
    { board: ".adcnt", page: "#main search button, #main search [role=status]" },
  ),
  omitted(
    "admin models",
    "ModelSummary carries no context length, capabilities or price (api/admin.yaml ModelSummary): 上下文, 能力 and 售价 are left out",
    3,
    4,
    5,
  ),
  rule("admin models", `${modelBasis}; a model out of sale is 已下线 (docs/frontend.md:44)`, {
    board: ".qtw tbody .admdl, .qtw tbody .qtag",
    page: "#main tbody [class*='_model_']",
  }),
  rule(
    "admin models",
    "docs/frontend.md:189: an author's Chinese outside the admin's own words is not in its subset",
    { board: ".qtw tbody tr:nth-child(7) > :nth-child(2)", page: "#main tbody tr:nth-child(7) > :nth-child(2)" },
    { glyphs: true },
  ),
  rule("admin models", "the lines are the mocked suppliers' (the scene does not feed the board's upstreams yet)", {
    board: ".qtw tbody tr > :nth-child(7)",
    page: "#main tbody tr > :nth-child(4)",
  }),
  omitted(
    "admin model-authors",
    "Author is a slug and a name (api/admin.yaml Author): no model count, so no 模型 column",
    3,
  ),
  rule(
    "admin model-authors",
    "antialias: the board's bold <b> and the page's medium text land a subpixel apart in the authors' names",
    { board: ".qtw tbody td:first-child b", page: "#main tbody td:first-child span" },
    { glyphs: true },
  ),
  rule(
    "admin model-authors",
    "docs/frontend.md:189: a name's Chinese outside the admin's own words is not in its subset, and 500 is drawn at 400",
    { board: ".qtw tbody tr:nth-child(6) td:first-child b", page: "#main tbody tr:nth-child(6) td:first-child span" },
    { glyphs: true },
  ),
];

const priceFormat =
  "docs/frontend.md:45: a price is written 输入 / 输出 with its currency after it and the unit in the table's foot, where the board writes ¥ before each figure";

const pricing: Ruling[] = [
  rule("admin pricing", modelBasis, { board: ".qtw tbody .admdl", page: "#main tbody [class*='_model_']" }),
  column("admin pricing", priceFormat, 2),
  column("admin pricing", priceFormat, 3),
  column("admin pricing", `${priceFormat}; the change against the current price beside a new one is not written`, 4),
  column(
    "admin pricing",
    "the preview gives the proposal's margin alone (api/admin.yaml PricingPreviewRow margin_ratio), so the board's current → new is one figure",
    5,
  ),
  column(
    "admin pricing",
    "docs/frontend.md:45: 变动原因 is not in the publication list; the column is the price's state",
    6,
  ),
  rule("admin pricing", "docs/frontend.md:45: 低于底价 is written in the state column", {
    board: ".qtw tbody tr:nth-child(6) > :nth-child(7)",
  }),
  rule("admin pricing", "docs/frontend.md:45: the unit is said in the table's foot", {
    page: "#main section > footer",
  }),
  omitted(
    "admin pricing-rules",
    "docs/frontend.md:45: a rule has no name and its floor is not applied this version, so 规则 and 底线 are not columns",
    1,
    5,
  ),
  rule(
    "admin pricing-rules",
    "the board's first column is 规则, left out, so its 对象 keeps a middle column's padding; and a model's slug is `<author>/<model>` (api/admin.yaml ModelSlug)",
    { board: ".qtw tr > :nth-child(2)", page: "#main tr > :nth-child(1)" },
  ),
  rule(
    "admin exchange-rates",
    "docs/frontend.md:189: a person's Chinese name is not in the admin's subset",
    { board: ".qch p", page: "#main .qch p" },
    { glyphs: true },
  ),
  rule(
    "admin pricing-rules",
    "docs/frontend.md:201: a switch that is off is edged in --ctl-line, which the board does not draw",
    { board: ".qtw tbody tr:nth-child(4) .sw2", page: "#main tbody tr:nth-child(4) [role=switch]" },
  ),
  rule(
    "admin exchange-rates",
    "a new pair is added from 添加汇率 in the page's head; the board has no way to add one",
    { page: "#main [data-page-head] > div:last-child" },
  ),
  rule(
    "admin exchange-rates",
    "历史 lists every version with its reason, beside 设置汇率; the board's card has no place for it",
    { page: '#main section button:has-text("历史")' },
  ),
  rule(
    "admin pricing-rules",
    "docs/frontend.md:45: the preview of the stored rules is kept, opened from 预览售价 beside 新建规则",
    { board: ".qpa", page: "#main [data-page-head] > div:last-child" },
  ),
];

const upstreamAccounts =
  "the rows and figures are the mocked API's accounts; the board's per-account avatar, tags, 本月花费 and 24-hour line, and the RMB balance, have no operation to come from (docs/frontend.md:43 待定)";

// The pages not compared with the board's data yet keep their earlier rulings.
const earlier: Ruling[] = [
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
];

const routing: Ruling[] = [
  rule(
    "admin routing-sources",
    "docs/frontend.md:189: a name's Chinese outside the admin's own words is not in its subset",
    { board: ".qtw tbody tr:nth-child(3) .qkn > b", page: "#main tbody tr:nth-child(3) [class*='_name_']" },
    { glyphs: true },
  ),
  column(
    "admin routing-sources",
    "the board's 线路 has no operation (no endpoint says which class it was recognised as); the page's last column holds 停用 for a class that is not built in",
    6,
  ),
];

export const adminSupplyRulings: Ruling[] = [
  ...catalog,
  ...pricing,
  ...routing,
  ...earlier,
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
