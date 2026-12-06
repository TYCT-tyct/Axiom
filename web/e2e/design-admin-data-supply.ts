import type { AdminState } from "./admin-data.ts";
import { useExchangeRates } from "./admin-finance-api.ts";
import { type Schemas, tierId, uuid } from "./admin-fixtures.ts";
import { useBoardPrices } from "./admin-pricing.ts";
import { useSourceClasses } from "./admin-routing.ts";
import { type BoardData, boardNow } from "./design-admin-data.ts";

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
type BoardModel = { id: string; by: string; src: Schemas["PriceSource"]; st: string };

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
