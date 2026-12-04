import { expect, it } from "vitest";
import { backTarget, modelPath, routeOf } from "./paths";

const origin = "https://ai.example";

it("reads a model's page from its two-part path, dots and all", () => {
  expect(routeOf("/models/acme/claude-3.5")).toEqual({ page: "model", id: "acme/claude-3.5" });
  expect(routeOf("/models/")).toEqual({ page: "list" });
  expect(modelPath("acme/claude-3.5")).toBe("/models/acme/claude-3.5");
});

it.each([
  ["?from=rank", "", { from: "rank", href: "/rankings/models", history: false }],
  ["?from=lines", `${origin}/models/lines`, { from: "lines", href: "/models/lines", history: true }],
  ["?from=nowhere", `${origin}/models?q=a`, { from: "list", href: "/models", history: true }],
  ["", "https://elsewhere.example/models", { from: "list", href: "/models", history: false }],
])("takes 返回 for %s back to the page it names", (search, referrer, want) => {
  expect(backTarget(search, referrer, origin)).toEqual(want);
});
