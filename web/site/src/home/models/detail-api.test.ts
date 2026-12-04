import { describe, expect, it } from "vitest";
import type { Entry } from "./catalog";
import { endpointsOf, sample } from "./detail-api";

const words = { hello: "Hello", key: "KEY" };
const entry = (type: Entry["type"]) => ({ id: "acme/m", author: "acme", type }) as Entry;

describe("the call section", () => {
  it.each([
    ["embedding", "/v1/embeddings", '"input"'],
    ["rerank", "/v1/rerank", '"query"'],
  ] as const)("gives a %s model its own route and sample", (type, path, member) => {
    expect(endpointsOf(entry(type)).map((one) => one.path)).toEqual([path]);
    const code = sample(entry(type), "curl", "https://api.example/v1", words);
    expect(code).toContain(`https://api.example${path}`);
    expect(code).toContain(member);
  });

  it("sends a rerank model a query and documents, never the embeddings input", () => {
    const code = sample(entry("rerank"), "curl", "https://api.example/v1", words);
    expect(code).toContain('"documents"');
    expect(code).not.toContain("embeddings");
    expect(code).not.toContain('"input"');
  });
});
