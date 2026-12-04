import type { Schemas } from "@axiom/api";

// What the models pages compute from the catalog (listPublicModels), the usage rollups (listModelStats) and the lines
// (listLines). Every number comes from those answers: a model or line without a number is left out of what that number
// orders, never counted as 0 (the contract's「—」rule).

export type Model = Schemas["PublicModel"];
export type Stats = Schemas["ModelStats"];
export type Line = Schemas["Line"];
export type Row = { model: Model; stats: Stats };

// The vendor's official price of an item per million tokens (other units per unit), from the catalog's reference
// price: the price every models page shows.
export function priceOf(model: Model, item: "input" | "output" | "cache_read") {
  const rate = model.reference_pricing?.rates.find((one) => one.item === item && one.headline);
  return rate?.display_amount === undefined ? undefined : Number(rate.display_amount);
}

const isFree = (model: Model) =>
  model.id.endsWith(":free") || (priceOf(model, "input") === 0 && priceOf(model, "output") === 0);
const isPaidText = (model: Model) => (model.type ?? "text") === "text" && !isFree(model);

// A month of the compare page's sample load: 2 million input and 0.5 million output tokens a day for 30 days.
export function monthlyCost(model: Model) {
  const input = priceOf(model, "input");
  const output = priceOf(model, "output");
  return input === undefined || output === undefined ? undefined : (2 * input + 0.5 * output) * 30;
}

// The price the cheapest set orders by: three parts input to one part output, as the price map's axis.
function blended(model: Model) {
  const input = priceOf(model, "input");
  const output = priceOf(model, "output");
  return input === undefined || output === undefined ? undefined : (3 * input + output) / 4;
}

// The listed models that have statistics, paired: a model of the rollups the catalog no longer lists is dropped.
function joined(models: readonly Model[], stats: readonly Stats[]): Row[] {
  const byId = new Map(models.map((model) => [model.id, model]));
  return stats.flatMap((one) => {
    const model = byId.get(one.model);
    return model ? [{ model, stats: one }] : [];
  });
}

const descending =
  <T>(value: (item: T) => number) =>
  (a: T, b: T) =>
    value(b) - value(a);

export type Period = "today" | "week" | "month" | "growth";
// 增长最快 compares with the week before and only ranks models past this many tokens this week, so a model that went
// from nothing to little does not lead.
const growthFloor = 3e8;
const periodTokens = {
  today: "tokens_today",
  week: "tokens_week",
  month: "tokens_month",
  growth: "tokens_week",
} as const;

export type RankRow = Row & { value: number };

// rankRows orders the models by their tokens in the period, most first; growth orders the models past growthFloor by
// their change on the week before, a model new this week (no change) first.
export function rankRows(models: readonly Model[], stats: readonly Stats[], period: Period): RankRow[] {
  const rows = joined(models, stats).flatMap((row) => {
    const value = row.stats[periodTokens[period]];
    return value === undefined ? [] : [{ ...row, value }];
  });
  if (period !== "growth") {
    return rows.sort(descending((row) => row.value));
  }
  return rows
    .filter((row) => row.value >= growthFloor)
    .sort(descending((row) => row.stats.week_change ?? Number.POSITIVE_INFINITY));
}

export type Series = { key: string; label: string; values: number[] };
const weeksOf = 12;
const topMakers = 5;

// addWeeks adds week by week the 12-week usage of the rows (or series) given.
function addWeeks(weeks: readonly (readonly number[] | undefined)[]) {
  return Array.from({ length: weeksOf }, (_, i) => weeks.reduce((sum, one) => sum + (one?.[i] ?? 0), 0));
}
const rowWeeks = (rows: readonly Row[]) => addWeeks(rows.map((row) => row.stats.weekly_tokens));

const withWeeks = (models: readonly Model[], stats: readonly Stats[]) =>
  joined(models, stats).filter((row) => row.stats.weekly_tokens?.length === weeksOf);

// makerSeries adds each maker's models over the last 12 weeks: the five largest this week by name, the rest as one.
export function makerSeries(models: readonly Model[], stats: readonly Stats[]): Series[] {
  const byMaker = new Map<string, Row[]>();
  for (const row of withWeeks(models, stats)) {
    byMaker.set(row.model.author, [...(byMaker.get(row.model.author) ?? []), row]);
  }
  const makers = [...byMaker.entries()]
    .map(([key, rows]) => ({ key, label: rows[0]?.model.author_name ?? key, values: rowWeeks(rows) }))
    .sort(descending((maker) => maker.values[weeksOf - 1] ?? 0));
  const rest = makers.slice(topMakers);
  const other = rest.length ? [{ key: "other", label: "", values: addWeeks(rest.map((maker) => maker.values)) }] : [];
  return [...makers.slice(0, topMakers), ...other];
}

// openSeries adds the models whose weights are closed and open; a model the catalog says nothing of is in neither.
export function openSeries(models: readonly Model[], stats: readonly Stats[]): Series[] {
  const rows = withWeeks(models, stats).filter((row) => row.model.open_weights !== undefined);
  if (!rows.length) {
    return [];
  }
  return [false, true].map((open) => ({
    key: open ? "open" : "closed",
    label: "",
    values: rowWeeks(rows.filter((row) => row.model.open_weights === open)),
  }));
}

export type Measure = "speed" | "first";

// fastestRows orders the paid text models by their median output speed (most first) or time to first token (least
// first); free models are left out, as their speed says more about the free tier than the model.
export function fastestRows(models: readonly Model[], stats: readonly Stats[], measure: Measure): Row[] {
  const rows = joined(models, stats).filter((row) => isPaidText(row.model));
  if (measure === "speed") {
    return rows
      .filter((row) => row.stats.tokens_per_second_p50 !== undefined)
      .sort(descending((row) => row.stats.tokens_per_second_p50 ?? 0));
  }
  return rows
    .filter((row) => row.stats.first_token_ms_p50 !== undefined)
    .sort((a, b) => (a.stats.first_token_ms_p50 ?? 0) - (b.stats.first_token_ms_p50 ?? 0));
}

export type LineFilter = { q: string; noTraining: boolean; noRetention: boolean; regions: readonly string[] };
export const noLineFilter: LineFilter = { q: "", noTraining: false, noRetention: false, regions: [] };

const noTraining = (line: Line) => line.trains_on_requests === "no";
const noRetention = (line: Line) => line.retention_days === 0;

// filterLines keeps the lines every chosen condition allows (regions are alternatives), most tokens first.
export function filterLines(lines: readonly Line[], filter: LineFilter): Line[] {
  const q = filter.q.trim().toLowerCase();
  return lines
    .filter(
      (line) =>
        (!filter.noTraining || noTraining(line)) &&
        (!filter.noRetention || noRetention(line)) &&
        (!filter.regions.length || filter.regions.includes(line.region ?? "")) &&
        (!q || `${line.name} ${line.id} ${line.region ?? ""}`.toLowerCase().includes(q)),
    )
    .sort(descending((line) => line.tokens_week ?? -1));
}

// lineCounts says how many lines each filter option holds; a line without a recorded region offers no region.
export function lineCounts(lines: readonly Line[]) {
  const regions = new Map<string, number>();
  for (const line of lines) {
    if (line.region) {
      regions.set(line.region, (regions.get(line.region) ?? 0) + 1);
    }
  }
  return {
    noTraining: lines.filter(noTraining).length,
    noRetention: lines.filter(noRetention).length,
    regions: [...regions.entries()],
  };
}

const freshDays = 30;
const dayMs = 86_400_000;

// discover picks the starting points the 发现 page shows from real data. The picks that need evaluation scores
// (最划算, 最强开源, 最强编程) have no source and are not here: the page shows them as 待定.
export function discover(models: readonly Model[], stats: readonly Stats[], today: Date) {
  const usage = (model: Model) => stats.find((one) => one.model === model.id)?.tokens_week ?? -1;
  return {
    top: rankRows(models, stats, "week").slice(0, 4),
    fastest: fastestRows(models, stats, "speed"),
    fresh: models
      .filter((model) => model.released && today.getTime() - Date.parse(model.released) <= freshDays * dayMs)
      .sort((a, b) => (b.released ?? "").localeCompare(a.released ?? "")),
    alias: models.filter((model) => model.alias).sort(descending(usage)),
    free: models.filter(isFree).sort(descending(usage)),
    media: models.filter((model) => model.type === "image" || model.type === "video").sort(descending(usage)),
  };
}

export const maxCompare = 4;

// readIds reads the compare page's models from its address (?ids=a/x,b/y): distinct, at most four.
export function readIds(search: string) {
  const ids = (new URLSearchParams(search).get("ids") ?? "").split(",").map((id) => id.trim());
  return [...new Set(ids.filter(Boolean))].slice(0, maxCompare);
}

export function withIds(search: string, ids: readonly string[]) {
  const params = new URLSearchParams(search);
  if (ids.length) {
    params.set("ids", ids.join(","));
  } else {
    params.delete("ids");
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

// bestOf is the value a compare row marks: the least or the most of two or more known values, none when they tie.
export function bestOf(values: readonly (number | undefined)[], better: "low" | "high") {
  const known = values.filter((value): value is number => value !== undefined);
  if (known.length < 2 || known.every((value) => value === known[0])) {
    return undefined;
  }
  return better === "low" ? Math.min(...known) : Math.max(...known);
}

// compareSets are the ready-made sets the empty compare page offers that our data can fill: the flagship (the dearest
// paid text model by output price) of each of the four makers used most this week, and the four cheapest paid text
// models. 写代码 needs usage by task and 中文 the vendors' countries, neither of which the catalog has: 待定.
export function compareSets(models: readonly Model[], stats: readonly Stats[]) {
  const makerUse = new Map<string, number>();
  for (const row of joined(models, stats)) {
    makerUse.set(row.model.author, (makerUse.get(row.model.author) ?? 0) + (row.stats.tokens_week ?? 0));
  }
  const paid = models.filter(isPaidText);
  const flagship = [...makerUse.entries()].sort(descending(([, tokens]) => tokens)).flatMap(([author]) => {
    const own = paid.filter((model) => model.author === author && priceOf(model, "output") !== undefined);
    return own.sort(descending((model) => priceOf(model, "output") ?? 0)).slice(0, 1);
  });
  const cheapest = paid
    .filter((model) => blended(model) !== undefined)
    .sort((a, b) => (blended(a) ?? 0) - (blended(b) ?? 0));
  return {
    flagship: flagship.slice(0, maxCompare).map((model) => model.id),
    cheapest: cheapest.slice(0, maxCompare).map((model) => model.id),
  };
}

export const evalKeys = ["overall", "coding", "reasoning", "math", "long_context", "chinese"] as const;
export type EvalKey = (typeof evalKeys)[number];

// evalRows orders the models with a score on the key, highest first.
export function evalRows(models: readonly Model[], stats: readonly Stats[], key: EvalKey) {
  return joined(models, stats)
    .filter((row) => row.stats.evaluation?.[key] !== undefined)
    .sort(descending((row) => row.stats.evaluation?.[key] ?? 0));
}
