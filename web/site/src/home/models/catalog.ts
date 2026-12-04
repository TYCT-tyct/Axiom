import type { Schemas } from "@axiom/api";

// The models pages' view of one model: the catalog's public projection (listPublicModels) joined with what Axiom saw of
// it (listModelStats) and, signed in, what the account spent on it this month (listModelSpend). Every number the pages
// show comes from here; a figure the answers leave out stays undefined and is shown as「—」, never as 0.

export type ModelType = NonNullable<Schemas["PublicModel"]["type"]>;
export type InputKind = NonNullable<Schemas["PublicModel"]["input_modalities"]>[number];
export type OutputKind = "text" | "image" | "video" | "embedding";
export type Feature = "tools" | "reasoning" | "structured_output" | "web_search" | "prompt_cache";
export type Stats = Schemas["ModelStats"];

export const modelTypes: readonly ModelType[] = ["text", "image", "video", "audio", "embedding", "rerank"];
export const inputKinds: readonly InputKind[] = ["text", "image", "file", "audio", "video"];
export const outputKinds: readonly OutputKind[] = ["text", "image", "video", "embedding"];
export const features: readonly Feature[] = ["tools", "reasoning", "structured_output", "web_search", "prompt_cache"];

// A price the pages show: the vendor's reference price per million tokens, or per unit of another kind (an image, a
// second of audio). `text` is the API's decimal as sent; `value` is only for sorting, filtering and arithmetic.
export type PriceUnit = "mtok" | "piece" | "second" | "character" | "use";
export type Price = { text: string; value: number; unit: PriceUnit };

export type Entry = {
  id: string;
  name: string;
  author: string;
  maker: string;
  type: ModelType;
  released?: string;
  description?: string;
  descriptionZh?: string;
  openWeights?: boolean;
  context: number;
  maxOutput?: number;
  inputs: InputKind[];
  outputs: OutputKind[];
  features: Feature[];
  params: string[];
  family?: string;
  alias?: string;
  input?: Price;
  output?: Price;
  cacheRead?: Price;
  cacheWrite?: Price;
  search?: Price;
  free: boolean;
  lines: string[];
  stats?: Stats;
  spend?: Schemas["Money"];
  // the family's other models, newest first, when this is the newest of its family
  older: Entry[];
};

type Rate = Schemas["ModelRate"];

const units: Record<Schemas["ModelUnit"], PriceUnit> = {
  token: "mtok",
  piece: "piece",
  second: "second",
  character: "character",
  use: "use",
};

function priceOf(rates: readonly Rate[], items: readonly Schemas["ModelItem"][]): Price | undefined {
  for (const item of items) {
    const rate = rates.find((one) => one.item === item && one.headline);
    const text = rate?.display_amount;
    if (rate && text !== undefined) return { text, value: Number(text), unit: units[rate.unit] };
  }
  return undefined;
}

// The items each column of a price reads, first one priced wins: a speech model is priced by the second it hears, an
// image model by the picture it makes. A rerank model is priced only by the search it runs.
function pricesOf(pricing: Schemas["ModelPricing"] | undefined) {
  const rates = pricing?.currency === "USD" ? pricing.rates : [];
  return {
    input: priceOf(rates, ["input", "audio_in_second", "character_in", "request"]),
    output: priceOf(rates, ["output", "image_out_piece", "audio_out_second"]),
    cacheRead: priceOf(rates, ["cache_read"]),
    cacheWrite: priceOf(rates, ["cache_write"]),
    search: priceOf(rates, ["web_search"]),
  };
}

const abilityFeature: Partial<Record<Schemas["ModelAbility"], Feature>> = {
  tools: "tools",
  reasoning: "reasoning",
  structured_output: "structured_output",
  web_search: "web_search",
  prompt_cache: "prompt_cache",
};

function inputsOf(model: Schemas["PublicModel"]): InputKind[] {
  if (model.input_modalities) return model.input_modalities;
  const kinds: InputKind[] = ["text"];
  if (model.abilities.includes("images")) kinds.push("image");
  if (model.abilities.includes("documents")) kinds.push("file");
  return kinds;
}

function outputsOf(model: Schemas["PublicModel"], type: ModelType): OutputKind[] {
  const listed = model.output_modalities?.filter((kind): kind is OutputKind => kind !== "audio");
  if (listed) return listed;
  return type === "audio" || type === "rerank" ? ["text"] : [type as OutputKind];
}

function entryOf(model: Schemas["PublicModel"], stats?: Stats, spend?: Schemas["Money"]): Entry {
  const type = model.type ?? "text";
  const prices = pricesOf(model.reference_pricing);
  const free =
    model.id.endsWith(":free") ||
    (type === "text" && prices.input?.value === 0 && (prices.output === undefined || prices.output.value === 0));
  return {
    id: model.id,
    name: model.name,
    author: model.author,
    maker: model.author_name || model.author,
    type,
    released: model.released,
    description: model.description,
    descriptionZh: model.description_zh,
    openWeights: model.open_weights,
    context: model.context_length,
    maxOutput: model.max_output,
    inputs: inputsOf(model),
    outputs: outputsOf(model, type),
    features: model.abilities.flatMap((ability) => abilityFeature[ability] ?? []),
    params: model.supported_parameters ?? [],
    family: model.family,
    alias: model.alias,
    ...prices,
    free,
    lines: (model.endpoints ?? []).map((endpoint) => endpoint.name),
    stats,
    spend,
    older: [],
  };
}

// Newer first: by release day, a model without one after those with, then by ID so the order is total.
const byRelease = (a: Entry, b: Entry) =>
  (b.released ?? "").localeCompare(a.released ?? "") || a.id.localeCompare(b.id);

// buildCatalog joins the three answers. A family's newest model stands for the family in the list and carries the
// others as its older versions; every model, older or not, is in `byId` for its own page.
export function buildCatalog(
  models: readonly Schemas["PublicModel"][],
  stats: readonly Stats[] = [],
  spend: readonly Schemas["ModelSpend"][] = [],
) {
  const statsBy = new Map(stats.map((one) => [one.model, one]));
  const spendBy = new Map(spend.map((one) => [one.model, one.spend]));
  const all = models.map((model) => entryOf(model, statsBy.get(model.id), spendBy.get(model.id)));
  const families = new Map<string, Entry[]>();
  for (const entry of all) {
    if (entry.family) families.set(entry.family, [...(families.get(entry.family) ?? []), entry]);
  }
  const heads: Entry[] = [];
  for (const entry of all) {
    const family = entry.family ? (families.get(entry.family) ?? []).slice().sort(byRelease) : [entry];
    if (family[0] !== entry) continue;
    entry.older = family.slice(1);
    heads.push(entry);
  }
  return { entries: heads, byId: new Map(all.map((entry) => [entry.id, entry])) };
}

export type Catalog = ReturnType<typeof buildCatalog>;

// A model released within the last 30 days is marked new.
export function isNew(entry: Entry, now: Date) {
  if (!entry.released) return false;
  const released = Date.parse(`${entry.released}T00:00:00Z`);
  return now.getTime() - released <= 30 * 86_400_000;
}

// The figure the pages call 首字: the time to first token, or, for a model that streams nothing, the time a generation
// takes; `generated` says which.
export function firstOf(stats: Stats | undefined) {
  if (stats?.first_token_ms_p50 !== undefined) return { ms: stats.first_token_ms_p50, generated: false };
  if (stats?.generation_ms_p50 !== undefined) return { ms: stats.generation_ms_p50, generated: true };
  return undefined;
}

export const availabilityOf = (counts: { counted: number; failed: number } | undefined) =>
  counts && counts.counted > 0 ? (counts.counted - counts.failed) / counts.counted : undefined;
