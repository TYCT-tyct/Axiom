import { describe, expect, it } from "vitest";
import { type SearchModel, searchResults } from "./search-results";

const model = (id: string, name: string, author: string): SearchModel => ({ id, name, author });
const models = Array.from({ length: 10 }, (_, i) => model(`acme/m${i}`, `Model ${i}`, "acme"));
const pages = [
  { key: "models", label: "全部模型" },
  { key: "lines", label: "线路" },
  { key: "discover", label: "发现" },
  { key: "compare", label: "对比" },
  { key: "rankings", label: "模型排行" },
  { key: "speed", label: "速度排行" },
  { key: "evals", label: "评测" },
];
const docs = [
  { key: "start", label: "快速开始", note: "换掉 Base URL 和 Key 就能用" },
  { key: "api", label: "接口参考", note: "对话、图片、语音、向量" },
  { key: "billing", label: "线路和计费", note: "自动换线路，只按成功的计费" },
  { key: "faq", label: "常见问题", note: "充值、发票、限额" },
];
const sizes = (query: string, list = models) => {
  const found = searchResults(query, list, pages, docs);
  return [found.models.length, found.pages.length, found.docs.length];
};

describe("the search's results", () => {
  it.each([
    { name: "with nothing typed: five models, four pages, two docs", query: "", want: [5, 4, 2] },
    { name: "blank space counts as nothing typed", query: "   ", want: [5, 4, 2] },
    { name: "a query keeps at most eight models", query: "model", want: [8, 0, 0] },
    { name: "every page and doc that matches", query: "排行", want: [0, 2, 0] },
    { name: "a doc matches by its note too", query: "base url", want: [0, 0, 1] },
    { name: "nothing found", query: "zzz", want: [0, 0, 0] },
  ])("$name", ({ query, want }) => {
    expect(sizes(query)).toEqual(want);
  });

  it.each([
    ["by name", "Sonnet"],
    ["by ID", "acme/claude"],
    ["by maker", "anthropic"],
  ])("finds a model %s, whatever the case", (_, query) => {
    const list = [model("acme/claude-x", "Claude Sonnet", "anthropic"), model("b/y", "Other", "b")];
    expect(searchResults(query.toUpperCase(), list, pages, docs).models.map((m) => m.id)).toEqual(["acme/claude-x"]);
  });

  it("keeps the models in the order they came", () => {
    expect(searchResults("", models, pages, docs).models.map((m) => m.id)).toEqual(models.slice(0, 5).map((m) => m.id));
  });
});
