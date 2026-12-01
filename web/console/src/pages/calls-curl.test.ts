import type { Schemas } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { callCurl } from "./calls-curl";

const call = (over: Partial<Schemas["Call"]>) =>
  ({ model: "openai/gpt-5", request_class: "chat", ...over }) as Schemas["Call"];

describe("callCurl", () => {
  it.each([
    ["chat", "https://api.example.com/v1/chat/completions", "messages"],
    ["messages", "https://api.example.com/v1/messages", "max_tokens"],
    ["responses", "https://api.example.com/v1/responses", "input"],
    ["completions", "https://api.example.com/v1/completions", "prompt"],
    ["embeddings", "https://api.example.com/v1/embeddings", "input"],
    ["rerank", "https://api.example.com/v1/rerank", "query"],
    ["compact", "https://api.example.com/v1/responses/compact", "input"],
  ])("rebuilds a %s call's request line with a placeholder where its content was", (request_class, url, field) => {
    const text = callCurl(call({ request_class }), "https://api.example.com/");
    expect(text).toContain(`curl ${url} \\`);
    expect(text).toContain('"model":"openai/gpt-5"');
    expect(text).toContain(`"${field}"`);
    expect(text).toContain("Bearer $AXIOM_API_KEY");
  });

  it("holds nothing the call's owner sent: not its key, address or app headers", () => {
    const text = callCurl(
      call({ ip: "203.0.113.7", key_id: "key_secretid", app_title: "my-title", app_referer: "https://app.test" }),
      "https://api.example.com",
    );
    for (const leaked of ["203.0.113.7", "key_secretid", "my-title", "app.test"]) expect(text).not.toContain(leaked);
  });

  it("has no request line for a class it does not know", () => {
    expect(callCurl(call({ request_class: "future" }), "https://api.example.com")).toBeUndefined();
  });

  it("has none without the site's API address", () => {
    expect(callCurl(call({}), "")).toBeUndefined();
  });
});
