import type { Schemas } from "@axiom/api";

// The endpoint is the call's request class, which names the conversation format the client used (a call recorded before
// the classes told them apart is `chat`). The body each kind of call is made with, with a placeholder where the call's own content was: the call log keeps no
// conversation (docs/domains/observability.md), so the line can say which endpoint and model and no more.
const endpoints: Record<string, { path: string; body: Record<string, unknown> }> = {
  chat: { path: "/v1/chat/completions", body: { messages: [{ role: "user", content: "<your prompt>" }] } },
  messages: {
    path: "/v1/messages",
    body: { max_tokens: 1024, messages: [{ role: "user", content: "<your prompt>" }] },
  },
  responses: { path: "/v1/responses", body: { input: "<your prompt>" } },
  completions: { path: "/v1/completions", body: { prompt: "<your prompt>" } },
  embeddings: { path: "/v1/embeddings", body: { input: "<your input>" } },
  rerank: { path: "/v1/rerank", body: { query: "<your query>", documents: ["<your documents>"] } },
  compact: { path: "/v1/responses/compact", body: { input: "<your input>" } },
};

// callCurl is the request that made a call, as far as the call log knows it, on the site's API address, with the key
// left to the environment. Undefined when the address or the kind of call is not known.
export function callCurl(call: Schemas["Call"], apiBase: string): string | undefined {
  const endpoint = endpoints[call.request_class];
  if (!apiBase || !endpoint) return undefined;
  const body = JSON.stringify({ model: call.model, ...endpoint.body });
  return [
    `curl ${apiBase.replace(/\/+$/, "")}${endpoint.path} \\`,
    '  -H "Authorization: Bearer $AXIOM_API_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '${body}'`,
  ].join("\n");
}
