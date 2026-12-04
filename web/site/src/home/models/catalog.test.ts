import { describe, expect, it } from "vitest";
import { buildCatalog } from "./catalog";
import { contextText } from "./format";

describe("buildCatalog", () => {
  it("keeps an undeclared output limit unknown, shown as 「—」, never 0", () => {
    const { byId } = buildCatalog([
      { id: "acme/vectors", name: "vectors", author: "acme", context_length: 8192, streams: false, abilities: [] },
    ]);
    const entry = byId.get("acme/vectors");
    expect(entry?.maxOutput).toBeUndefined();
    expect(contextText(entry?.maxOutput)).toBe("—");
  });
});
