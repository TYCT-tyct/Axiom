import {
  type Entry,
  type Feature,
  features,
  type InputKind,
  inputKinds,
  type ModelType,
  modelTypes,
  type OutputKind,
  outputKinds,
} from "./catalog";

// The list's filters, sort and view, kept in the address (useUrlParams) so reload, Back and a pasted link keep them.
// The three sliders hold a stop: context at least ctxStops, input price at most priceStops, output speed at least
// tpsStops. A stop at its default filters nothing.

export type Sort = "hot" | "new" | "cheap" | "ctx" | "fast" | "tps";
export const sorts: readonly Sort[] = ["hot", "new", "cheap", "ctx", "fast", "tps"];
export type Tab = "all" | ModelType;
export type View = "card" | "table";

export type Filters = {
  tab: Tab;
  q: string;
  inputs: InputKind[];
  outputs: OutputKind[];
  features: Feature[];
  makers: string[];
  lines: string[];
  ctx: number;
  price: number;
  tps: number;
  mine: boolean;
  sort: Sort;
  view: View;
};

export const ctxStops = [0, 128_000, 256_000, 1_000_000] as const;
// left to right: free only, $1, $5, any price
export const priceStops = [0, 1, 5, Number.POSITIVE_INFINITY] as const;
export const tpsStops = [0, 50, 100, 200] as const;
const anyPrice = priceStops.length - 1;

export const emptyFilters: Filters = {
  tab: "all",
  q: "",
  inputs: [],
  outputs: [],
  features: [],
  makers: [],
  lines: [],
  ctx: 0,
  price: anyPrice,
  tps: 0,
  mine: false,
  sort: "hot",
  view: "card",
};

// The groups a filter belongs to: an option's count is the models it would leave with every other group applied.
export type Group = "tab" | "inputs" | "outputs" | "features" | "makers" | "lines" | "ctx" | "price" | "tps" | "mine";
export type ListGroup = "inputs" | "outputs" | "features" | "makers" | "lines";

const has: Record<ListGroup, (entry: Entry, value: string) => boolean> = {
  inputs: (entry, value) => entry.inputs.includes(value as InputKind),
  outputs: (entry, value) => entry.outputs.includes(value as OutputKind),
  features: (entry, value) => entry.features.includes(value as Feature),
  makers: (entry, value) => entry.author === value,
  lines: (entry, value) => entry.lines.includes(value),
};

export const hasOption = (entry: Entry, group: ListGroup, value: string) => has[group](entry, value);

function searched(entry: Entry, q: string) {
  const words = q.trim().toLowerCase();
  if (!words) return true;
  const text = [
    entry.id,
    entry.name,
    entry.maker,
    entry.author,
    entry.description,
    entry.descriptionZh,
    ...entry.lines,
  ];
  return text.join(" ").toLowerCase().includes(words);
}

// A price stop keeps a free model at every stop and, past "free only", a text model whose input costs at most the stop;
// models priced by another unit are not compared with a per-token price.
function priced(entry: Entry, stop: number) {
  if (stop === anyPrice) return true;
  if (entry.free) return true;
  const limit = priceStops[stop] ?? 0;
  return stop > 0 && entry.type === "text" && entry.input?.unit === "mtok" && entry.input.value <= limit;
}

// Each group's test. Within a list of kinds every chosen one must hold; among makers or lines any chosen one will do.
const tests: Record<Group, (entry: Entry, f: Filters) => boolean> = {
  tab: (entry, f) => f.tab === "all" || entry.type === f.tab,
  inputs: (entry, f) => f.inputs.every((value) => has.inputs(entry, value)),
  outputs: (entry, f) => f.outputs.every((value) => has.outputs(entry, value)),
  features: (entry, f) => f.features.every((value) => has.features(entry, value)),
  makers: (entry, f) => f.makers.length === 0 || f.makers.includes(entry.author),
  lines: (entry, f) => f.lines.length === 0 || entry.lines.some((line) => f.lines.includes(line)),
  ctx: (entry, f) => entry.context >= (ctxStops[f.ctx] ?? 0),
  price: (entry, f) => priced(entry, f.price),
  // a model whose speed is not known passes only when no speed is asked for
  tps: (entry, f) => f.tps === 0 || (entry.stats?.tokens_per_second_p50 ?? -1) >= (tpsStops[f.tps] ?? 0),
  mine: (entry, f) => !f.mine || entry.spend !== undefined,
};
const groups = Object.keys(tests) as Group[];

// matches says whether an entry passes every filter but the skipped group's.
export function matches(entry: Entry, f: Filters, skip?: Group): boolean {
  return searched(entry, f.q) && groups.every((group) => group === skip || tests[group](entry, f));
}

// A figure the answers left out sorts after every known one, in either direction.
const desc = (a: number | undefined, b: number | undefined) =>
  (b ?? Number.NEGATIVE_INFINITY) - (a ?? Number.NEGATIVE_INFINITY);
const asc = (a: number | undefined, b: number | undefined) =>
  (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY);
const week = (entry: Entry) => entry.stats?.tokens_week;
const textFirst = (entry: Entry) => (entry.type === "text" ? 0 : 1);
const cost = (entry: Entry) =>
  entry.free ? 0 : entry.input && entry.output ? entry.input.value + entry.output.value : entry.input?.value;
const first = (entry: Entry) => entry.stats?.first_token_ms_p50 ?? entry.stats?.generation_ms_p50;

const order: Record<Sort, (a: Entry, b: Entry) => number> = {
  hot: (a, b) => desc(week(a), week(b)),
  new: (a, b) => (b.released ?? "").localeCompare(a.released ?? ""),
  cheap: (a, b) => textFirst(a) - textFirst(b) || asc(cost(a), cost(b)) || desc(week(a), week(b)),
  ctx: (a, b) => b.context - a.context || desc(week(a), week(b)),
  fast: (a, b) => asc(first(a), first(b)),
  tps: (a, b) => desc(a.stats?.tokens_per_second_p50, b.stats?.tokens_per_second_p50),
};

export function sortEntries(entries: readonly Entry[], sort: Sort): Entry[] {
  return entries.slice().sort((a, b) => order[sort](a, b) || a.id.localeCompare(b.id));
}

export const visible = (entries: readonly Entry[], f: Filters) =>
  sortEntries(
    entries.filter((entry) => matches(entry, f)),
    f.sort,
  );

export function tabCounts(entries: readonly Entry[], f: Filters): Record<Tab, number> {
  const passing = entries.filter((entry) => matches(entry, f, "tab"));
  const counts = { all: passing.length } as Record<Tab, number>;
  for (const type of modelTypes) counts[type] = passing.filter((entry) => entry.type === type).length;
  return counts;
}

export function optionCount(entries: readonly Entry[], f: Filters, group: ListGroup, value: string) {
  return entries.filter((entry) => matches(entry, f, group) && has[group](entry, value)).length;
}

// The makers or lines a group offers, most used this week first.
export function ranked(entries: readonly Entry[], keys: (entry: Entry) => readonly string[]) {
  const usage = new Map<string, number>();
  for (const entry of entries) {
    for (const key of keys(entry)) usage.set(key, (usage.get(key) ?? 0) + (week(entry) ?? 0));
  }
  return [...usage].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key]) => key);
}

// The headline under the title: every model, or what the filters found, and how many makers they come from.
export function summary(entries: readonly Entry[], shown: readonly Entry[]) {
  return {
    found: shown.length !== entries.length,
    count: shown.length,
    makers: new Set(shown.map((entry) => entry.author)).size,
  };
}

// The chosen conditions, one removable chip each, in the order the filter column lists them.
export type Chip =
  | { group: ListGroup; value: string }
  | { group: "ctx" | "price" | "tps"; value: number }
  | { group: "mine" };

export function chipsOf(f: Filters): Chip[] {
  const chips: Chip[] = [];
  for (const group of ["inputs", "outputs", "features", "makers", "lines"] as const) {
    for (const value of f[group]) chips.push({ group, value });
  }
  if (f.ctx) chips.push({ group: "ctx", value: f.ctx });
  if (f.price !== anyPrice) chips.push({ group: "price", value: f.price });
  if (f.tps) chips.push({ group: "tps", value: f.tps });
  if (f.mine) chips.push({ group: "mine" });
  return chips;
}

export function withoutChip(f: Filters, chip: Chip): Filters {
  if (chip.group === "mine") return { ...f, mine: false };
  if (chip.group === "price") return { ...f, price: anyPrice };
  if (chip.group === "ctx" || chip.group === "tps") return { ...f, [chip.group]: 0 };
  const value = chip.value;
  const list: readonly string[] = f[chip.group];
  return { ...f, [chip.group]: list.filter((one) => one !== value) };
}

// 清除 takes every condition away, the search and the type tab with them, and keeps the sort and the view.
export const cleared = (f: Filters): Filters => ({ ...emptyFilters, sort: f.sort, view: f.view });

export function toggled(f: Filters, group: ListGroup, value: string): Filters {
  const list: readonly string[] = f[group];
  return { ...f, [group]: list.includes(value) ? list.filter((one) => one !== value) : [...list, value] };
}

// --- the address ---------------------------------------------------------------------------------------------------

export const filterDefaults = {
  tab: "all",
  q: "",
  in: "",
  out: "",
  cap: "",
  maker: "",
  line: "",
  ctx: "0",
  price: String(anyPrice),
  tps: "0",
  mine: "",
  sort: "hot",
  view: "card",
};
type Params = typeof filterDefaults;

const listOf = <T extends string>(text: string, allowed?: readonly T[]) =>
  [...new Set(text.split(",").filter((one) => one !== ""))].filter(
    (one): one is T => !allowed || allowed.includes(one as T),
  );
const stopOf = (text: string, fallback: number) => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : fallback;
};
const oneOf = <T extends string>(text: string, allowed: readonly T[], fallback: T) =>
  allowed.includes(text as T) ? (text as T) : fallback;

// A hand-edited value outside its set reads as the default, so a link cannot put the page in a state it has no words for.
export function parseFilters(params: Params): Filters {
  return {
    tab: oneOf<Tab>(params.tab, ["all", ...modelTypes], "all"),
    q: params.q,
    inputs: listOf(params.in, inputKinds),
    outputs: listOf(params.out, outputKinds),
    features: listOf(params.cap, features),
    makers: listOf(params.maker),
    lines: listOf(params.line),
    ctx: stopOf(params.ctx, 0),
    price: stopOf(params.price, anyPrice),
    tps: stopOf(params.tps, 0),
    mine: params.mine === "1",
    sort: oneOf(params.sort, sorts, "hot"),
    view: oneOf<View>(params.view, ["card", "table"], "card"),
  };
}

export function paramsOf(f: Filters): Params {
  return {
    tab: f.tab,
    q: f.q,
    in: f.inputs.join(","),
    out: f.outputs.join(","),
    cap: f.features.join(","),
    maker: f.makers.join(","),
    line: f.lines.join(","),
    ctx: String(f.ctx),
    price: String(f.price),
    tps: String(f.tps),
    mine: f.mine ? "1" : "",
    sort: f.sort,
    view: f.view,
  };
}
