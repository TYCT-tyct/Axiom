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
  {
    ...column(
      "admin pricing",
      `${priceFormat}; the change against the current price beside a new one is not written`,
      4,
    ),
    widths: [1440, 820],
  },
  // A phone shows the model and its new price alone: the rows with a new price write it in the page's format, and the
  // board writes an unchanged price itself where the page says 没有变化 (the current price is in the row's drawer).
  rule(
    "admin pricing",
    `${priceFormat}; the change against the current price beside a new one is not written`,
    {
      board: ".qtw tbody tr:is(:nth-child(1), :nth-child(3), :nth-child(6)) > :nth-child(4)",
      page: "#main tbody tr:is(:nth-child(1), :nth-child(3), :nth-child(6)) > :nth-child(4)",
    },
    { columns: true, widths: [390] },
  ),
  rule(
    "admin pricing",
    "a phone hides 当前售价; the board then writes an unchanged price in 新售价, where the page keeps 没有变化 and the price is in the row's drawer",
    {
      board: ".qtw tbody tr:is(:nth-child(2), :nth-child(4), :nth-child(5)) > :nth-child(4)",
      page: "#main tbody tr:is(:nth-child(2), :nth-child(4), :nth-child(5)) > :nth-child(4)",
    },
    { widths: [390] },
  ),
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
  omitted("admin pricing-rules", "docs/frontend.md:45: a rule has no name, so 规则 is not a column", 1),
  column(
    "admin pricing-rules",
    "docs/frontend.md:45: a rule's floor is not applied this version, so the board's 底线 is not drawn; the page's column there is 更新时间, a kept product feature (PricingRule.updated_at)",
    5,
    4,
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
    "a new pair is added from 添加汇率 in the page's head (after the cards on a phone, so the tabs stay where the board's are); the board has no way to add one",
    { page: "#main [data-page-head] > div:last-child" },
    { widths: [1440, 820] },
  ),
  rule(
    "admin exchange-rates",
    "a new pair is added from 添加汇率, after the cards on a phone; the board has no way to add one",
    { page: '#main button:has-text("添加汇率")' },
    { widths: [390] },
  ),
  rule(
    "admin exchange-rates",
    "历史, which lists every version with its reason, is kept after 最近 10 版; the board's card has no place for it",
    { board: ".adfxh > span:first-child", page: "#main [class*='_figure_'] + [class*='_foot_'] > span:first-child" },
  ),
  rule(
    "admin pricing-rules",
    "docs/frontend.md:45: the preview of the stored rules is kept, opened from 预览售价 beside 新建规则",
    { board: ".qpa", page: "#main [data-page-head] > div:last-child" },
  ),
];

const upstreamTbd = "docs/frontend.md:43: 待定 until the API gives the figure";

const upstreams: Ruling[] = [
  ...["admin suppliers", "admin upstream-keys"].map(edges),
  omitted("admin suppliers", `${upstreamTbd}: an account's 本月花费`, 7),
  column("admin suppliers", `${upstreamTbd}: the balance in yuan; the page writes it in the account's own unit`, 5),
  column(
    "admin suppliers",
    `${upstreamTbd}: the 24-hour line; the page marks the success rate with its state's dot`,
    8,
    7,
  ),
  rule("admin suppliers", `${upstreamTbd}: an account's tags`, { board: ".qtw tbody .adtags" }),
  rule(
    "admin suppliers",
    "an account's status is its sync's (api/admin.yaml SupplierStatus); the board's 成功率下降 is the monitor's figure, which the success column shows",
    {
      board: '.qtw tbody tr:has-text("Harbor") > :nth-child(3)',
      page: '#main tbody tr:has-text("Harbor") > :nth-child(3)',
    },
  ),
  rule("admin suppliers", `${upstreamTbd}: a standby account's 备用`, {
    board: '.qtw tbody tr:has-text("AWS Bedrock") > :nth-child(9)',
    page: '#main tbody tr:has-text("AWS Bedrock") > :nth-child(8)',
  }),
  rule(
    "admin suppliers",
    `${upstreamTbd}: the month's cost split by way; the figure is the overview's month, which the board sums from its accounts`,
    { board: ".adkpi > :nth-child(2)", page: "#main section[aria-label] > :nth-child(2)" },
  ),
  rule(
    "admin upstream-keys",
    "添加 Key needs an upstream account chosen first; the product binds a key from the account's own page, so the head keeps 全部同步 and 添加上游账号 (docs/frontend.md:43)",
    { board: ".qpa", page: "#main [data-page-head] > div:nth-child(2)" },
  ),
  rule(
    "admin upstream-keys",
    "a credential has no state for its line's first check (api/admin.yaml CredentialStatus): the board's 等待检测 is an active key's 正常",
    {
      board:
        ".qtw tbody tr:is(:nth-child(5), :nth-child(6), :nth-child(8), :nth-child(9), :nth-child(10)) > :nth-child(6)",
      page: "#main tbody tr:is(:nth-child(5), :nth-child(6), :nth-child(8), :nth-child(9), :nth-child(10)) > :nth-child(6)",
    },
  ),
  column(
    "admin upstream-keys",
    "docs/frontend.md:275: a list writes a time older than an hour as 11-02 09:00, where the board writes the day alone",
    7,
  ),
  rule(
    "admin supplier",
    "the board's 请求设置 tab (header and parameter overrides, proxy) has no operation: Supplier in api/admin.yaml carries none",
    { board: ".adtabs", page: "#main [role=tablist]" },
  ),
];

// The pages not compared with the board's data yet keep their earlier rulings.
const earlier: Ruling[] = [
  ...["admin routing-presets", "admin plugins"].map(edges),
  rule("admin plugins", "the board's icon tile before a plugin's name has no place in a card's head (Card)", {
    board: ".adplug .qch",
    page: "#main section[aria-labelledby] .qch",
  }),
  rule(
    "admin plugins",
    "a plugin's figures are of the last 24 hours, the product's window, where the board's are today's: the requests, their hours and each row's figure",
    {
      board: ".adplug .adplm, .adplug dd",
      page: "#main section[aria-labelledby] [class*='_row_'], #main section[aria-labelledby] dd",
    },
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
    "admin routing-models",
    "docs/frontend.md:47: a route's 第一梯队 has no operation, so the figures are the listed models, thin margins and single lines",
    { board: ".adkpi", page: "#main section[aria-label]" },
  ),
  omitted("admin routing-models", "docs/frontend.md:47: a route's 第一梯队 has no operation", 3),
  rule("admin routing-models", modelBasis, { board: ".qtw tbody .admdl", page: "#main tbody [class*='_model_']" }),
  column(
    "admin routing-models",
    "docs/frontend.md:47: the cheapest line's cost comes from the price preview; a route's weighted cost has no operation",
    4,
    3,
  ),
  column("admin routing-models", priceFormat, 5, 4),
  column(
    "admin routing-models",
    "docs/frontend.md:47: the first tier's success has no operation; the column is the line that is now cheapest",
    7,
    6,
  ),
  rule(
    "admin routing-presets",
    "docs/frontend.md:47: a preset is made in the layer its button names, at the toolbar's end, where the board has one 新建预设 in the head",
    { board: ".qpa", page: '#main search button:has-text("新建")' },
  ),
  column(
    "admin routing-presets",
    "a line is named by its account's name (api/admin.yaml Supplier has no short name), where the board writes North/default; the rules beyond the order are summed up as RulesSummary says them",
    3,
  ),
  column(
    "admin routing-presets",
    "RoutingPreset.keys counts the keys bound to a preset (api/admin.yaml), where the board counts accounts",
    5,
  ),
  rule(
    "admin routing-sources",
    "docs/frontend.md:189: a name's Chinese outside the admin's own words is not in its subset",
    { board: ".qtw tbody tr:nth-child(3) .qkn > b", page: "#main tbody tr:nth-child(3) [class*='_name_']" },
    { glyphs: true },
  ),
  column(
    "admin routing-sources",
    "the board's 线路 has no operation (no endpoint says which class it was recognised as); the page's last column is 更新时间, a kept product feature (SourceClass.updated_at), with 停用 for a class that is not built in",
    6,
  ),
];

export const adminSupplyRulings: Ruling[] = [...catalog, ...pricing, ...routing, ...upstreams, ...earlier];
