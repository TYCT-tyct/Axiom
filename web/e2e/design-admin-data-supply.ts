import type { AdminState } from "./admin-data.ts";
import { useExchangeRates } from "./admin-finance-api.ts";
import { type Schemas, tierId, uuid } from "./admin-fixtures.ts";
import { useMonitorLines } from "./admin-monitor-api.ts";
import { usePluginStats } from "./admin-plugins-api.ts";
import { useBoardPrices } from "./admin-pricing.ts";
import { useRoutingPresets, useSourceClasses } from "./admin-routing.ts";
import { boardSupplierActivity } from "./admin-supplier-board.ts";
import { addSupplierTypes } from "./admin-supply.ts";
import { type BoardData, boardNow, money } from "./design-admin-data.ts";

// The AxAdmin board's demo data (its script's AD) for the upstream, model, routing, pricing and plugin pages, put into
// the mocked API one adapter per API shape, as design-admin-data.ts does for the user pages.

const rows = <T>(ad: BoardData, key: string) => ad[key] as unknown as T[];

type BoardSource = { slug: string; n: string; en: string; pos: number; match: string; conds: string[] };

// boardSources puts the board's source classes (路由, 来源类别) in place of the built-in three. The board writes each
// condition in words; the API types them, so a class gets as many header conditions as the board lists.
export function boardSources(state: AdminState, ad: BoardData) {
  useSourceClasses(
    state,
    rows<BoardSource>(ad, "sources").map((source) => ({
      slug: source.slug,
      name: source.en,
      name_zh: source.n,
      description: "",
      position: source.pos,
      fallback: false,
      system: false,
      rules: {
        match: source.match === "全部满足" ? "all" : "any",
        conditions: source.conds.map((_, i) => ({ evidence: "header", name: `x-source-${i}`, operator: "present" })),
      },
      revision: 1,
      updated_at: boardNow.toISOString(),
    })) satisfies Schemas["SourceClass"][],
  );
}

type BoardAuthor = { slug: string; n: string };
type BoardModel = { id: string; by: string; ctx: string; caps: string[]; src: Schemas["PriceSource"]; st: string };

// boardCatalog puts the board's authors and models (模型, 目录 and 作者) in place of the mocked ones. A model's slug is
// `<author>/<model>` (api/admin.yaml ModelSlug), where the board writes the model's name alone.
export function boardCatalog(state: AdminState, ad: BoardData) {
  state.authors = rows<BoardAuthor>(ad, "authors").map((author) => ({ slug: author.slug, name: author.n }));
  const base = state.models[0] as Schemas["Model"];
  state.models = rows<BoardModel>(ad, "models").map((model, i) => ({
    ...base,
    id: uuid(5, i + 1),
    slug: `${model.by}/${model.id}` as Schemas["ModelSlug"],
    author: model.by as Schemas["AuthorSlug"],
    status: model.st === "listed" ? "listed" : "retired",
    price_source: model.src,
    spec: {
      ...base.spec,
      context_length: Number(model.ctx.replaceAll(",", "")),
      abilities: model.caps.flatMap((cap) => (cap === "图片" ? ["images"] : cap === "工具" ? ["tools"] : [])),
    },
  }));
}

type BoardRule = { target: string; aud: string; method: string; on: boolean };

// boardRules puts the board's price rules (定价, 价格规则) in place of the mocked ones, over the board's models and tiers.
// A rule targets one model (api/admin.yaml PricingTarget), so the board's rule for two names the first.
export function boardRules(state: AdminState, ad: BoardData) {
  boardCatalog(state, ad);
  state.tiers = (ad.tiers as unknown as string[]).map((name, i) => ({ id: tierId(i + 1), name }));
  const model = (name: string) => state.models.find((m) => m.slug.endsWith(`/${name}`));
  state.rules = rows<BoardRule>(ad, "rules").map((rule, i) => {
    const first = model(rule.target.split("、")[0] ?? "");
    const tier = state.tiers.find((ref) => rule.aud === `${ref.name}等级`);
    return {
      id: uuid(7, i + 1),
      rev: 1,
      enabled: rule.on,
      target: first ? { kind: "model", id: first.id } : { kind: "all" },
      audience: tier ? { kind: "tier", id: tier.id } : { kind: "all" },
      method: {
        kind: "reference_multiplier",
        multiplier: rule.method.replace(/^参考价 × /, ""),
        currency_conversion: "face",
      },
      constraints: {},
      updated_at: boardNow.toISOString(),
    };
  });
}

type BoardRate = { pair: string; ver: number; at: string; by: string; hist: number[] };

// boardRates puts the board's rates (定价, 汇率) and their last ten versions in place of the mocked pair. The API keeps a
// pair in alphabetical order as an exact fraction (docs/domains/billing.md「汇率」), so the board's USD → CNY 7.2 is kept
// as CNY/USD 10000/72000, one version a day back from the board's latest.
export function boardRates(state: AdminState, ad: BoardData) {
  useExchangeRates(
    state,
    // The list names a pair by its newest version, in the order the pairs were first written: the board's first last.
    rows<BoardRate>(ad, "fx")
      .toReversed()
      .flatMap((rate, pair) => {
        const [from = "", to = ""] = rate.pair.split(" → ");
        const [base, quote] = [from, to].sort() as [string, string];
        const [day, clock] = rate.at.split(" ");
        const latest = new Date(`2026-${day}T${clock}:00+08:00`).getTime();
        return [...rate.hist].reverse().map((value, back) => {
          const scaled = String(Math.round(value * 10_000));
          const [numerator, denominator] = base === from ? [scaled, "10000"] : ["10000", scaled];
          return {
            id: uuid(34, pair * 100 + back + 1),
            base,
            quote,
            numerator,
            denominator,
            version: rate.ver - back,
            source: "manual",
            kind: "adjustment",
            reason: "",
            created_by: rate.by,
            created_at: new Date(latest - back * 86_400_000).toISOString(),
          };
        });
      }),
  );
}

type BoardPrice = {
  m: string;
  cur: number[];
  cand: number[];
  cost: number[];
  floor: number[];
  st: string;
  marN: number;
};

// perToken writes the board's yuan per million tokens as the contract's price of one token: the decimal point six
// places left, no float.
function perToken(perMillion: number) {
  const [whole = "0", fraction = ""] = String(perMillion).split(".");
  const digits = `${whole.padStart(7, "0")}${fraction}`;
  return `${digits.slice(0, -6 - fraction.length)}.${digits.slice(-6 - fraction.length)}`
    .replace(/^0+(?=\d)/, "")
    .replace(/\.?0+$/, "");
}

const yuan = ([input = 0, output = 0]: number[]): Schemas["PriceSchedule"] => ({
  v: 1,
  currency: "CNY",
  rates: { input: perToken(input), output: perToken(output) },
});

// A price the rule asks below the floor waits like any other: what marks it is its requested price under the floor.
const priceStatus = { 待发布: "pending", 已是最新: "published", 低于底价: "pending" } as const;

// boardPrices puts the board's sale prices (定价, 售价) in place of the mocked publications, and each model's cost and new
// margin in place of the preview's stand-in, over the board's models and its pricing policy.
export function boardPrices(state: AdminState, ad: BoardData) {
  boardCatalog(state, ad);
  const pub = rows<BoardPrice>(ad, "pub");
  const modelOf = (name: string) => state.models.find((m) => m.slug.endsWith(`/${name}`)) as Schemas["Model"];
  useBoardPrices(state, {
    publications: pub.map((price, i) => ({
      model_id: modelOf(price.m).id,
      audience: { kind: "all" },
      candidate_id: uuid(10, i),
      current_id: uuid(11, i),
      status: priceStatus[price.st as keyof typeof priceStatus],
      schedule: yuan(price.st === "低于底价" ? price.floor : price.cand),
      requested: yuan(price.cand),
      current_schedule: yuan(price.cur),
      floor: yuan(price.floor),
    })),
    rows: new Map(
      pub.map((price, i) => [
        modelOf(price.m).id,
        {
          model_id: modelOf(price.m).id,
          slug: modelOf(price.m).slug,
          endpoint_id: uuid(9, i),
          status: price.st === "低于底价" ? "below_floor" : "priced",
          sale: yuan(price.cand),
          current_sale: yuan(price.cur),
          cost: yuan(price.cost),
          margin_ratio: (price.marN / 100).toFixed(3),
        },
      ]),
    ),
  });
}

type BoardGroup = { g: string; r: number; n: number; was: number; tok?: string };
type BoardSupplier = {
  id: string;
  name: string;
  kind: string;
  way?: string;
  fmt?: string;
  origin: string;
  acct: string;
  cur: string;
  bal: string;
  days: number | null;
  st: string;
  ok: number | null;
  gr?: BoardGroup[];
  ven?: string;
};
type BoardLine = { id: string; sup: string; group: string; on: boolean; ok: number | null; share: number };
type BoardKey = {
  ref: string;
  line: string;
  conc: number;
  used: number;
  rpm: number;
  now: number;
  at: string;
  bad?: string;
};
type BoardEndpoint = { model: string; line: string; fmt: string[]; on: boolean };

// The board's systems and vendors as the API names an adapter, with the name the types list gives each.
const boardKinds: Record<string, { kind: string; name: string }> = {
  "new-api": { kind: "newapi", name: "New API" },
  sub2api: { kind: "sub2api", name: "Sub2API" },
  自定义接口: { kind: "compatible", name: "Custom API" },
  deepseek: { kind: "deepseek", name: "DeepSeek" },
  openai: { kind: "openai", name: "OpenAI" },
  vertex: { kind: "vertex", name: "Vertex AI" },
  bedrock: { kind: "bedrock", name: "AWS Bedrock" },
};
const kindOf = (supplier: BoardSupplier) =>
  (boardKinds[supplier.ven ?? ""] ?? boardKinds[supplier.kind] ?? boardKinds["new-api"]) as {
    kind: string;
    name: string;
  };
const modeOf = (supplier: BoardSupplier): Schemas["SupplierMode"] =>
  supplier.way === "cloud" ? "cloud" : supplier.way === "custom" ? "direct" : "relay";
const supplierStatus = (st: string): Schemas["SupplierStatus"] =>
  st === "paused" ? "paused" : st === "setup" ? "connecting" : "active";

// Where a relay group's key came from, as the board says it: the sync made it (系统建的) or a person pasted it (自己贴的).
const tokenSource = (supplier: BoardSupplier, line: BoardLine) =>
  ({ 系统建的: "made", 自己贴的: "pasted" })[supplier.gr?.find((group) => group.g === line.group)?.tok ?? ""] as
    | "made"
    | "pasted"
    | undefined;

// The board's balance as the account's own: "¥8,420.50" is 8420.50 of a unit worth one yuan, "$1,284.20" of one worth a
// dollar; an account the board does not read a balance of has none.
function nativeBalance(supplier: BoardSupplier) {
  if (!/^[¥$]/.test(supplier.bal)) return {};
  return { balance_native: supplier.bal.replaceAll(/[^\d.]/g, ""), unit_value: "1" };
}

type Upstreams = { suppliers: BoardSupplier[]; lines: BoardLine[]; keys: BoardKey[]; endpoints: BoardEndpoint[] };

const groupId = (board: Upstreams, line: BoardLine) => uuid(3, board.lines.indexOf(line) + 1);
const linesOf = (board: Upstreams, supplier: BoardSupplier) => board.lines.filter((line) => line.sup === supplier.id);

// An account's groups: a relay's are the board's, the ones it takes in being lines; another way in has one per line.
function groupsOf(board: Upstreams, supplier: BoardSupplier, i: number): Schemas["SupplierGroup"][] {
  const own = linesOf(board, supplier);
  if (modeOf(supplier) !== "relay") {
    return own.map((line) => ({
      id: groupId(board, line),
      upstream_ref: line.group,
      name: line.group,
      ratio: "1",
      selected: true,
      present: true,
      codename: line.group,
      key_state: "ready" as const,
    }));
  }
  return (supplier.gr ?? []).map((group, g) => {
    const line = own.find((l) => l.group === group.g);
    return {
      id: line ? groupId(board, line) : uuid(3, 1000 + i * 20 + g),
      upstream_ref: group.g,
      name: group.g,
      ratio: String(group.r),
      model_count: group.n,
      ...(group.was ? { previous_ratio: String(group.was), ratio_changed_at: boardNow.toISOString() } : {}),
      selected: Boolean(line),
      present: true,
      ...(line ? { codename: group.g, key_state: "ready" as const } : {}),
    };
  });
}

function supplierOf(supplier: BoardSupplier, i: number): Schemas["Supplier"] {
  return {
    id: uuid(2, i + 1),
    name: supplier.name,
    kind: kindOf(supplier).kind,
    mode: modeOf(supplier),
    ...(supplier.way === "custom" ? { api_format: "openai" as const } : {}),
    origin: supplier.origin,
    upstream_account: supplier.acct,
    native_unit: supplier.cur === "USD" ? "usd" : "quota",
    settlement_currency: supplier.cur,
    status: supplierStatus(supplier.st),
    ...nativeBalance(supplier),
    ...(supplier.days === null ? {} : { balance_days: supplier.days }),
  };
}

function credentialsOf(board: Upstreams, supplier: BoardSupplier): Schemas["SupplierCredential"][] {
  const own = linesOf(board, supplier);
  return board.keys.flatMap((key, k) => {
    const line = own.find((l) => l.id === key.line);
    if (!line) return [];
    const source = tokenSource(supplier, line);
    return [
      {
        id: uuid(4, k + 1),
        group_id: groupId(board, line),
        upstream_key_ref: key.ref,
        status: key.bad ? ("rejected" as const) : ("active" as const),
        ...(source ? { key_source: source } : {}),
        max_concurrency: key.conc,
        requests_per_minute: key.rpm,
        created_at: new Date(`2026-${key.at}T09:00:00+08:00`).toISOString(),
        in_flight: key.used,
        requests_last_minute: key.now,
      },
    ];
  });
}

function endpointsOf(board: Upstreams, supplier: BoardSupplier, state: AdminState): Schemas["SupplierEndpoint"][] {
  const own = linesOf(board, supplier);
  return board.endpoints.flatMap((endpoint, e) => {
    const line = own.find((l) => l.id === endpoint.line);
    const model = state.models.find((m) => m.slug.endsWith(`/${endpoint.model}`));
    if (!line || !model) return [];
    return [
      {
        id: uuid(9, e + 1),
        group_id: groupId(board, line),
        model_id: model.id,
        upstream_name: endpoint.model,
        formats: endpoint.fmt as Schemas["ModelFormat"][],
        cost_state: "known" as const,
        enabled: endpoint.on,
      },
    ];
  });
}

// The last day's calls of each line: its share of a hundred thousand, its failures what its success leaves of them. An
// account with one line has the board's figure for the account, which is what the list shows.
function monitorLinesOf(board: Upstreams) {
  const supplierId = (id: string) => uuid(2, board.suppliers.findIndex((s) => s.id === id) + 1);
  return board.lines
    .filter((line) => line.share > 0)
    .map((line) => {
      const calls = line.share * 1000;
      const alone = board.lines.filter((other) => other.sup === line.sup && other.share > 0).length === 1;
      const ok = alone ? (board.suppliers.find((s) => s.id === line.sup)?.ok ?? line.ok) : line.ok;
      return {
        supplier_id: supplierId(line.sup),
        group_id: groupId(board, line),
        calls,
        failures: Math.round(calls * (1 - (ok ?? 100) / 100)),
      };
    });
}

// boardUpstreams puts the board's upstream accounts (上游) in place of the mocked ones: each with its groups, the lines
// taken in among them, their keys and the models they serve, and the last day's calls of each line in the monitor, so
// the list, an account's page, the keys and the pages that name lines hold what the board draws. An account's own page
// reads the first: first names the board's account to put there.
export function boardUpstreams(state: AdminState, ad: BoardData, first?: string) {
  boardCatalog(state, ad);
  const listed = rows<BoardSupplier>(ad, "sup");
  const board: Upstreams = {
    suppliers: first ? [...listed.filter((s) => s.id === first), ...listed.filter((s) => s.id !== first)] : listed,
    lines: rows<BoardLine>(ad, "lines"),
    keys: rows<BoardKey>(ad, "upk"),
    endpoints: rows<BoardEndpoint>(ad, "ep"),
  };
  addSupplierTypes(
    state,
    [...new Map(board.suppliers.map((s) => [kindOf(s).kind, { ...kindOf(s), mode: modeOf(s) }])).values()].filter(
      (type) => !["newapi", "openai", "compatible"].includes(type.kind),
    ),
  );
  state.suppliers = board.suppliers.map((supplier, i) => ({
    supplier: supplierOf(supplier, i),
    groups: groupsOf(board, supplier, i),
    credentials: credentialsOf(board, supplier),
    unbound_keys: [],
    endpoints: endpointsOf(board, supplier, state),
  }));
  // The board's accounts that are connecting stay so: the mock settles one on its second read.
  for (const detail of state.suppliers) {
    if (detail.supplier.status === "connecting") state.reads.set(detail.supplier.id, Number.NEGATIVE_INFINITY);
  }
  boardSupplierActivity(state, board.suppliers);
  useMonitorLines(state, { calls: 100_000, lines: monitorLinesOf(board) });
}

type BoardPreset = {
  n: string;
  slug: string;
  scope: string;
  ver: number;
  def: boolean;
  rules: [string, string[]][];
  used: number;
  st: string;
};

// boardPresets puts the board's presets (路由, 预设) in place of the mocked ones, over the board's upstreams so their
// lines have names. A preset's first rule is its line order, named by each line's codename; the board's rules for other
// models are model rules of the preset's own.
export function boardPresets(state: AdminState, ad: BoardData) {
  boardUpstreams(state, ad);
  const lines = rows<BoardLine>(ad, "lines");
  const codename = (letter: string) => lines.find((line) => line.id === letter)?.group ?? letter;
  const presets = rows<BoardPreset>(ad, "presets").map((preset, i): Schemas["RoutingPreset"] => {
    const [first, ...more] = preset.rules;
    return {
      id: uuid(16, i + 1),
      scope: preset.scope === "平台" ? "platform" : "site",
      slug: preset.slug,
      name: preset.n,
      revision: preset.ver,
      version: preset.ver,
      rules: {
        default: {},
        advanced: { order: (first?.[1] ?? []).map(codename) },
        ...(more.length ? { rules: more.map(([model]) => ({ model })) } : {}),
      } as Schemas["RoutingRules"],
      disabled: preset.st === "已停用",
      keys: preset.used,
      created_at: boardNow.toISOString(),
      updated_at: boardNow.toISOString(),
    };
  });
  useRoutingPresets(state, presets, uuid(16, rows<BoardPreset>(ad, "presets").findIndex((p) => p.def) + 1));
}

type BoardPlugin = {
  req: number;
  fail: number;
  avg: number;
  hours: number[];
  fee?: number;
  cost?: number;
  pages?: number;
};

// boardPlugins puts the board's plugin figures (插件, 概况) in place of the ones the mock counts from its calls: the
// board's hours of today are the last hours of the page's day.
export function boardPlugins(state: AdminState, ad: BoardData) {
  const plug = ad.plug as unknown as { web: BoardPlugin; file: BoardPlugin };
  const yuan = (value: number) => money(`¥${value}`);
  usePluginStats(state, [
    {
      plugin: "web",
      calls: plug.web.req,
      failures: plug.web.fail,
      uses: plug.web.req,
      mean_ms: Math.round(plug.web.avg * 1000),
      ...(plug.web.fee === undefined ? {} : { revenue: yuan(plug.web.fee) }),
      ...(plug.web.cost === undefined ? {} : { cost: yuan(plug.web.cost) }),
      hours: plug.web.hours,
    },
    {
      plugin: "file-parser",
      calls: plug.file.req,
      failures: plug.file.fail,
      uses: plug.file.pages ?? 0,
      mean_ms: Math.round(plug.file.avg * 1000),
      hours: plug.file.hours,
    },
  ]);
}
