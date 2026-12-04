import { describe, expect, it } from "vitest";
import {
  bestOf,
  compareSets,
  discover,
  evalRows,
  fastestRows,
  filterLines,
  type Line,
  lineCounts,
  type Model,
  makerSeries,
  monthlyCost,
  openSeries,
  priceOf,
  rankRows,
  readIds,
  type Stats,
  withIds,
} from "./data";

const rate = (item: string, display: string) => ({
  item,
  service_tier: "standard",
  unit: "token",
  amount: "0",
  headline: true,
  display_amount: display,
  display_per: 1_000_000,
});
const model = (id: string, extra: Partial<Model> & { prices?: [string, string] } = {}): Model => {
  const [input, output] = extra.prices ?? ["1", "2"];
  const { prices: _, ...rest } = extra;
  return {
    id,
    name: id.split("/")[1],
    author: id.split("/")[0],
    context_length: 1000,
    max_output: 100,
    streams: true,
    abilities: [],
    endpoints: [],
    type: "text",
    reference_pricing: {
      currency: "USD",
      basis: [],
      rates: [rate("input", input), rate("output", output)],
    },
    ...rest,
  } as Model;
};
const weeks = (last: number) => [...Array<number>(11).fill(1), last];

describe("priceOf", () => {
  it("reads the headline rate per million and leaves a missing one undefined", () => {
    const m = model("a/x", { prices: ["0.5", "4"] });
    expect(priceOf(m, "input")).toBe(0.5);
    expect(priceOf(m, "output")).toBe(4);
    expect(priceOf(m, "cache_read")).toBeUndefined();
    expect(priceOf({ ...m, reference_pricing: undefined }, "input")).toBeUndefined();
  });
  it("prices a month at two million input and half a million output a day", () => {
    expect(monthlyCost(model("a/x", { prices: ["1", "2"] }))).toBe((2 * 1 + 0.5 * 2) * 30);
    expect(monthlyCost({ ...model("a/x"), reference_pricing: undefined })).toBeUndefined();
  });
});

describe("rankRows", () => {
  const models = [model("a/one"), model("a/two"), model("b/three"), model("b/gone")];
  const stats: Stats[] = [
    { model: "a/one", tokens_today: 5, tokens_week: 4e8, tokens_month: 9e8, week_change: 0.1 },
    { model: "a/two", tokens_today: 9, tokens_week: 5e8, tokens_month: 1e9 },
    { model: "b/three", tokens_week: 1e8, week_change: 3 },
    { model: "x/unlisted", tokens_week: 9e9 },
  ];
  it.each([
    ["today", ["a/two", "a/one"]],
    ["week", ["a/two", "a/one", "b/three"]],
    ["month", ["a/two", "a/one"]],
    // only models past 300 million tokens this week; a model new this week leads
    ["growth", ["a/two", "a/one"]],
  ] as const)("orders %s and drops models without that number or not listed", (period, ids) => {
    expect(rankRows(models, stats, period).map((row) => row.model.id)).toEqual(ids);
  });
});

describe("makerSeries and openSeries", () => {
  const models = ["a", "b", "c", "d", "e", "f", "g"].map((author, i) =>
    model(`${author}/m`, { author_name: author.toUpperCase(), open_weights: i % 2 === 0 ? true : undefined }),
  );
  const stats = models.map((m, i) => ({ model: m.id, weekly_tokens: weeks(i + 1) }));
  it("keeps the five largest makers this week and folds the rest into one", () => {
    const series = makerSeries(models, stats);
    expect(series.map((s) => s.key)).toEqual(["g", "f", "e", "d", "c", "other"]);
    expect(series[0]?.label).toBe("G");
    expect(series[5]?.values[11]).toBe(1 + 2);
  });
  it("adds open and closed weights and leaves models the catalog says nothing of out", () => {
    const [closed, open] = openSeries(
      [model("a/x", { open_weights: false }), model("b/y", { open_weights: true }), model("c/z")],
      [
        { model: "a/x", weekly_tokens: weeks(3) },
        { model: "b/y", weekly_tokens: weeks(5) },
        { model: "c/z", weekly_tokens: weeks(100) },
      ],
    );
    expect([closed?.values[11], open?.values[11]]).toEqual([3, 5]);
  });
  it("draws nothing when no model has weekly numbers", () => {
    expect(makerSeries(models, [])).toEqual([]);
    expect(openSeries(models, [])).toEqual([]);
  });
});

describe("fastestRows", () => {
  const models = [
    model("a/fast"),
    model("a/slow"),
    model("a/free", { prices: ["0", "0"] }),
    model("a/pic", { type: "image" }),
    model("a/none"),
  ];
  const stats: Stats[] = [
    { model: "a/fast", tokens_per_second_p50: 200, first_token_ms_p50: 900 },
    { model: "a/slow", tokens_per_second_p50: 50, first_token_ms_p50: 300 },
    { model: "a/free", tokens_per_second_p50: 999, first_token_ms_p50: 1 },
    { model: "a/pic", tokens_per_second_p50: 999, first_token_ms_p50: 1 },
    { model: "a/none" },
  ];
  it.each([
    ["speed", ["a/fast", "a/slow"]],
    ["first", ["a/slow", "a/fast"]],
  ] as const)("orders paid text models by %s", (measure, ids) => {
    expect(fastestRows(models, stats, measure).map((row) => row.model.id)).toEqual(ids);
  });
});

describe("filterLines", () => {
  const line = (id: string, extra: Partial<Line>): Line => ({
    id,
    name: id,
    trains_on_requests: "unknown",
    models: [],
    ...extra,
  });
  const lines = [
    line("aa", { region: "美国", trains_on_requests: "no", retention_days: 0, tokens_week: 5 }),
    line("bb", { region: "美国", trains_on_requests: "no", retention_days: 30, tokens_week: 9 }),
    line("cc", { region: "日本", trains_on_requests: "yes" }),
    line("dd", {}),
  ];
  const none = { q: "", noTraining: false, noRetention: false, regions: [] };
  it.each([
    ["nothing", none, ["bb", "aa", "cc", "dd"]],
    ["no training", { ...none, noTraining: true }, ["bb", "aa"]],
    ["no retention", { ...none, noRetention: true }, ["aa"]],
    ["a region", { ...none, regions: ["日本"] }, ["cc"]],
    ["two regions", { ...none, regions: ["日本", "美国"] }, ["bb", "aa", "cc"]],
    ["a search on the region", { ...none, q: " 日 " }, ["cc"]],
    ["a search on the name", { ...none, q: "DD" }, ["dd"]],
    ["what matches nothing", { ...none, q: "zz" }, []],
  ])("keeps %s, most used first", (_, filter, ids) => {
    expect(filterLines(lines, filter).map((l) => l.id)).toEqual(ids);
  });
  it("counts each option over every line, regions in first-seen order", () => {
    expect(lineCounts(lines)).toEqual({
      noTraining: 2,
      noRetention: 1,
      regions: [
        ["美国", 2],
        ["日本", 1],
      ],
    });
  });
});

describe("discover", () => {
  const today = new Date("2026-12-04T08:00:00Z");
  const models = [
    model("a/big", { released: "2026-06-01", alias: "~a/big-latest" }),
    model("a/new", { released: "2026-11-20" }),
    model("a/newer", { released: "2026-12-01" }),
    model("b/free", { prices: ["0", "0"], released: "2026-10-01" }),
    model("b/video", { type: "video" }),
    model("c/fast", { alias: "~c/fast-latest" }),
  ];
  const stats: Stats[] = [
    { model: "a/big", tokens_week: 900, share: 0.6, tokens_per_second_p50: 40 },
    { model: "c/fast", tokens_week: 100, tokens_per_second_p50: 300 },
    { model: "a/new", tokens_week: 500 },
  ];
  const found = discover(models, stats, today);
  it("picks the most used, the fastest, the new, the aliased, the free and the media", () => {
    expect(found.top.map((row) => row.model.id)).toEqual(["a/big", "a/new", "c/fast"]);
    expect(found.fastest.map((row) => row.model.id)).toEqual(["c/fast", "a/big"]);
    expect(found.fresh.map((m) => m.id)).toEqual(["a/newer", "a/new"]);
    expect(found.alias.map((m) => m.id)).toEqual(["a/big", "c/fast"]);
    expect(found.free.map((m) => m.id)).toEqual(["b/free"]);
    expect(found.media.map((m) => m.id)).toEqual(["b/video"]);
  });
  it("has nothing to lead with when no model was used", () => {
    expect(discover(models, [], today).top).toEqual([]);
  });
});

describe("compare", () => {
  it.each([
    ["", []],
    ["?ids=a/x,b/y", ["a/x", "b/y"]],
    ["?ids=a/x,,a/x, b/y ", ["a/x", "b/y"]],
    ["?ids=1/a,2/b,3/c,4/d,5/e", ["1/a", "2/b", "3/c", "4/d"]],
  ])("reads the picked models from %j", (search, ids) => {
    expect(readIds(search)).toEqual(ids);
  });
  it("writes the picked models back beside the other parameters", () => {
    expect(withIds("?from=list", ["a/x", "b/y"])).toBe("?from=list&ids=a%2Fx%2Cb%2Fy");
    expect(withIds("?ids=a/x", [])).toBe("");
  });
  it.each([
    [[1, 2, 3], "low", 1],
    [[1, 2, 3], "high", 3],
    [[undefined, 2, 3], "low", 2],
    [[2, 2], "low", undefined],
    [[2, undefined], "high", undefined],
  ] as const)("marks the best of %j when %s wins", (values, better, best) => {
    expect(bestOf([...values], better)).toBe(best);
  });
  it("offers the flagships of the four most used makers and the four cheapest paid models", () => {
    const models = [
      model("a/small", { prices: ["1", "2"] }),
      model("a/large", { prices: ["10", "40"] }),
      model("b/one", { prices: ["0.1", "0.2"] }),
      model("c/one", { prices: ["3", "3"] }),
      model("d/one", { prices: ["0.2", "0.2"] }),
      model("e/one", { prices: ["5", "5"] }),
      model("f/free", { prices: ["0", "0"] }),
    ];
    const stats = ["a/small", "b/one", "c/one", "d/one", "e/one"].map((id, i) => ({ model: id, tokens_week: 10 - i }));
    const sets = compareSets(models, stats);
    expect(sets.flagship).toEqual(["a/large", "b/one", "c/one", "d/one"]);
    expect(sets.cheapest).toEqual(["b/one", "d/one", "a/small", "c/one"]);
  });
});

describe("evalRows", () => {
  const models = [model("a/x"), model("a/y"), model("a/z")];
  const stats: Stats[] = [
    { model: "a/x", evaluation: { as_of: "2026-12-01", overall: 70, coding: 90 } },
    { model: "a/y", evaluation: { as_of: "2026-12-01", overall: 80, coding: 60 } },
    { model: "a/z" },
  ];
  it.each([
    ["overall", ["a/y", "a/x"]],
    ["coding", ["a/x", "a/y"]],
    ["math", []],
  ] as const)("orders the scored models by %s", (key, ids) => {
    expect(evalRows(models, stats, key).map((row) => row.model.id)).toEqual(ids);
  });
});
