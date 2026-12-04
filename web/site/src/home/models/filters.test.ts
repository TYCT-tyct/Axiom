import type { Schemas } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { buildCatalog, type Entry, isNew } from "./catalog";
import {
  chipsOf,
  emptyFilters,
  type Filters,
  matches,
  optionCount,
  paramsOf,
  parseFilters,
  sortEntries,
  summary,
  tabCounts,
  toggled,
  visible,
  withoutChip,
} from "./filters";

const usd = (input: string, output: string, unit: Schemas["ModelUnit"] = "token"): Schemas["ModelPricing"] => ({
  currency: "USD",
  basis: [],
  rates: [
    {
      service_tier: "standard",
      item: unit === "token" ? "input" : "request",
      unit,
      amount: "0",
      headline: true,
      display_amount: input,
      display_per: 1_000_000,
    },
    {
      service_tier: "standard",
      item: unit === "token" ? "output" : "image_out_piece",
      unit: unit === "token" ? "token" : "piece",
      amount: "0",
      headline: true,
      display_amount: output,
      display_per: 1,
    },
  ],
});

function model(id: string, extra: Partial<Schemas["PublicModel"]> = {}): Schemas["PublicModel"] {
  const [author = "", name = ""] = id.split("/");
  return { id, name, author, context_length: 200_000, max_output: 8_000, streams: true, abilities: [], ...extra };
}

const models = [
  model("acme/sonnet", {
    author_name: "Acme",
    released: "2026-11-20",
    abilities: ["tools", "reasoning"],
    input_modalities: ["text", "image"],
    reference_pricing: usd("3", "15"),
    endpoints: [{ name: "north", context_length: 1, max_output: 1, streams: true, abilities: [], verified: true }],
  }),
  model("acme/haiku", {
    author_name: "Acme",
    released: "2026-06-01",
    reference_pricing: usd("0.8", "4"),
    context_length: 1_000_000,
  }),
  model("beta/free", { released: "2026-01-01", reference_pricing: usd("0", "0") }),
  model("beta/painter", { type: "image", output_modalities: ["image"], reference_pricing: usd("0", "0.04", "piece") }),
  model("acme/sonnet-old", { family: "sonnet", released: "2025-01-01" }),
  model("acme/sonnet-new", { family: "sonnet", released: "2026-02-01" }),
];
const stats: Schemas["ModelStats"][] = [
  { model: "acme/sonnet", tokens_week: 900, tokens_per_second_p50: 80, first_token_ms_p50: 700 },
  { model: "acme/haiku", tokens_week: 300, tokens_per_second_p50: 150, first_token_ms_p50: 400 },
  { model: "beta/free", tokens_week: 600 },
];
const catalog = buildCatalog(models, stats, [{ model: "acme/haiku", spend: { amount: "1", currency: "CNY" } }]);
const ids = (list: readonly Entry[]) => list.map((entry) => entry.id);
const f = (change: Partial<Filters>): Filters => ({ ...emptyFilters, ...change });

describe("buildCatalog", () => {
  it("folds a family's older models under its newest", () => {
    expect(ids(catalog.entries)).not.toContain("acme/sonnet-old");
    expect(ids(catalog.byId.get("acme/sonnet-new")?.older ?? [])).toEqual(["acme/sonnet-old"]);
    expect(catalog.byId.has("acme/sonnet-old")).toBe(true);
  });

  it("reads the reference price and tells a free model", () => {
    const sonnet = catalog.byId.get("acme/sonnet");
    expect(sonnet?.input).toEqual({ text: "3", value: 3, unit: "mtok" });
    expect(sonnet?.features).toEqual(["tools", "reasoning"]);
    expect(catalog.byId.get("beta/free")?.free).toBe(true);
    expect(catalog.byId.get("beta/painter")?.free).toBe(false);
    expect(catalog.byId.get("beta/painter")?.output?.unit).toBe("piece");
  });

  it("leaves a figure the answers lack undefined", () => {
    expect(catalog.byId.get("acme/sonnet-new")?.stats).toBeUndefined();
    expect(catalog.byId.get("acme/sonnet-new")?.input).toBeUndefined();
  });

  it("marks a model released in the last 30 days new", () => {
    const now = new Date("2026-12-04T12:00:00Z");
    expect(isNew(catalog.byId.get("acme/sonnet") as Entry, now)).toBe(true);
    expect(isNew(catalog.byId.get("acme/haiku") as Entry, now)).toBe(false);
  });
});

describe("filters", () => {
  it.each([
    ["the type tab", f({ tab: "image" }), ["beta/painter"]],
    ["a search over names, makers and lines", f({ q: "north" }), ["acme/sonnet"]],
    ["an input kind", f({ inputs: ["image"] }), ["acme/sonnet"]],
    ["a feature", f({ features: ["tools"] }), ["acme/sonnet"]],
    ["a maker", f({ makers: ["beta"] }), ["beta/free", "beta/painter"]],
    ["at least 1M of context", f({ ctx: 3 }), ["acme/haiku"]],
    ["free only", f({ price: 0 }), ["beta/free"]],
    ["at most $1 input, free included", f({ price: 1 }), ["acme/haiku", "beta/free"]],
    ["at least 100 tokens a second, unknown speeds out", f({ tps: 2 }), ["acme/haiku"]],
    ["only what the account used", f({ mine: true }), ["acme/haiku"]],
  ])("keeps the models of %s", (_, filters, want) => {
    expect(ids(catalog.entries.filter((entry) => matches(entry, filters))).sort()).toEqual(want.sort());
  });

  it("counts each tab and option with the other filters applied, and says what it found", () => {
    const filters = f({ makers: ["acme"], tab: "image" });
    expect(tabCounts(catalog.entries, filters)).toMatchObject({ all: 3, text: 3, image: 0 });
    // the maker group's own count ignores the maker already chosen
    expect(optionCount(catalog.entries, filters, "makers", "beta")).toBe(1);
    const all = summary(catalog.entries, visible(catalog.entries, emptyFilters));
    expect(all).toEqual({ found: false, count: 5, makers: 2 });
    expect(summary(catalog.entries, visible(catalog.entries, f({ makers: ["acme"] })))).toEqual({
      found: true,
      count: 3,
      makers: 1,
    });
  });

  it.each([
    ["hot", ["acme/sonnet", "beta/free", "acme/haiku"]],
    ["fast", ["acme/haiku", "acme/sonnet"]],
    ["tps", ["acme/haiku", "acme/sonnet"]],
    ["cheap", ["beta/free", "acme/haiku", "acme/sonnet"]],
    ["new", ["acme/sonnet", "acme/haiku", "acme/sonnet-new", "beta/free"]],
  ] as const)("sorts by %s, unknown figures last", (sort, head) => {
    expect(ids(sortEntries(catalog.entries, sort)).slice(0, head.length)).toEqual(head);
  });

  it("turns each condition into a chip that takes it away", () => {
    const filters = toggled(f({ ctx: 2, price: 1, mine: true }), "features", "tools");
    const chips = chipsOf(filters);
    expect(chips.map((chip) => chip.group)).toEqual(["features", "ctx", "price", "mine"]);
    const cleared = chips.reduce(withoutChip, filters);
    expect({ ...cleared, sort: "hot" }).toEqual(emptyFilters);
  });

  it("round-trips through the address and reads a bad value as the default", () => {
    const filters = f({ tab: "text", inputs: ["image"], makers: ["acme"], ctx: 2, price: 1, mine: true, sort: "new" });
    expect(parseFilters(paramsOf(filters))).toEqual(filters);
    const bad = parseFilters({ ...paramsOf(emptyFilters), tab: "music", ctx: "9", in: "image,smell", sort: "x" });
    expect(bad).toEqual(f({ inputs: ["image"] }));
  });
});
