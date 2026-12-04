import { describe, expect, it } from "vitest";
import { pastedTokens, readConnection, wayOf } from "./wizard-input";

it.each([
  [{ mode: "relay", entries: [] }, "relay"],
  [{ mode: "direct", entries: [] }, "custom"],
  [{ mode: "direct", entries: [{}] }, "cloud"],
  [{ mode: "cloud", entries: [] }, "cloud"],
] as const)("a type %j is added as %s", (type, way) => {
  expect(wayOf(type as never)).toBe(way);
});

describe("pasted connection info", () => {
  it.each([
    ["https://api.example.com/v1/chat/completions", { origin: "https://api.example.com", keys: [] }],
    [
      "https://api.example.com/v1\nsk-abcdefgh1234\nsk-abcdefgh1234",
      { origin: "https://api.example.com", keys: ["sk-abcdefgh1234"] },
    ],
    [
      `curl https://relay.example.cn/v1/messages -H "x-api-key: rk-secret-1" -H 'content-type: application/json'`,
      { origin: "https://relay.example.cn", keys: ["rk-secret-1"] },
    ],
    [
      "curl -s 'https://api.example.com:8443/v1/models' -H 'Authorization: Bearer sk-live-xyz123456'",
      { origin: "https://api.example.com:8443", keys: ["sk-live-xyz123456"] },
    ],
    [
      // a header that holds an address, before the target: the target is the URL argument
      `curl -H "Referer: https://other.example" -H "Authorization: Bearer sk-live-1" https://api.target.example/v1/chat`,
      { origin: "https://api.target.example", keys: ["sk-live-1"] },
    ],
    [
      `curl --url https://api.target.example/v1 -d '{"see":"https://other.example"}' -H 'x-api-key: k-1'`,
      { origin: "https://api.target.example", keys: ["k-1"] },
    ],
    [
      `curl https://api.openai.com/v1/chat/completions \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer sk-proj-abc123" \\\n  -d '{"model": "gpt-4o", "messages": []}'`,
      { origin: "https://api.openai.com", keys: ["sk-proj-abc123"] },
    ],
    [
      "curl -sS https://api.anthropic.com/v1/messages --header 'x-api-key: sk-ant-1' --header 'anthropic-version: 2023-06-01' --json '{}'",
      { origin: "https://api.anthropic.com", keys: ["sk-ant-1"] },
    ],
    ["curl https://a.example/v1 https://b.example/v1 -H 'x-api-key: k'", { problem: "curl" }],
    ["curl --proxy https://evil.example https://api.example.com/v1 -H 'x-api-key: k'", { problem: "curl" }],
    ["curl -x evil.example:8080 https://api.example.com/v1", { problem: "curl" }],
    ["curl --connect-to api.example.com:443:evil.example:443 https://api.example.com/v1", { problem: "curl" }],
    ["curl -K evil.cfg https://api.example.com/v1", { problem: "curl" }],
    ["curl -u user:pass https://api.example.com/v1", { problem: "curl" }],
    ['curl "https://api.example.com/v1', { problem: "curl" }],
    ["curl 'https://api.example.com/v1 -H 'x-api-key: k'", { problem: "curl" }],
    ["curl -H 'x-api-key: k' http://insecure.example/v1", { problem: "curl" }],
    ["curl https://a.example/v1\ncurl https://b.example/v1", { problem: "curl" }],
    ["https://a.example https://b.example sk-abcdefgh1234", { problem: "ambiguous" }],
    ["http://insecure.example.com sk-abcdefgh1234", { keys: ["sk-abcdefgh1234"] }],
    ["nothing to see", { problem: "nothing" }],
  ])("reads %j", (text, want) => {
    expect(readConnection(text)).toEqual(want);
  });
});

describe("pasted group tokens", () => {
  it.each([
    [
      "the token is the last word, the name the rest",
      "Team Alpha sk-a\nvip   sk-b",
      ["Team Alpha", "vip"],
      [],
      [
        ["Team Alpha", "sk-a"],
        ["vip", "sk-b"],
      ],
    ],
    ["a line with no token", "vip", ["vip"], [{ line: 1, kind: "noToken", name: "vip" }], []],
    [
      "a name no group has",
      "vip sk-b\nother sk-c",
      ["vip"],
      [{ line: 2, kind: "unknown", name: "other" }],
      [["vip", "sk-b"]],
    ],
    [
      "a group named twice",
      "vip sk-b\n\nvip sk-c",
      ["vip"],
      [{ line: 3, kind: "duplicate", name: "vip" }],
      [["vip", "sk-b"]],
    ],
    [
      "two groups of one name",
      "vip sk-b",
      ["vip", "vip"],
      [{ line: 0, kind: "sameName", name: "vip" }],
      [["vip", "sk-b"]],
    ],
  ])("%s", (_, text, names, problems, tokens) => {
    const got = pastedTokens(text, names);
    expect(got.problems).toEqual(problems);
    expect([...got.tokens]).toEqual(tokens);
  });
});
