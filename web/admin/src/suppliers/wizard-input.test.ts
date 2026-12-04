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
    ["http://insecure.example.com sk-abcdefgh1234", { keys: ["sk-abcdefgh1234"] }],
    ["nothing to see", { keys: [] }],
  ])("reads %j", (text, want) => {
    expect(readConnection(text)).toEqual(want);
  });
});

it.each([
  [
    "default sk-a\nvip sk-b",
    ["default", "vip"],
    {
      tokens: [
        ["default", "sk-a"],
        ["vip", "sk-b"],
      ],
      missing: [],
      unknown: [],
    },
  ],
  [
    "default sk-a\nother sk-c\n\n",
    ["default", "vip"],
    { tokens: [["default", "sk-a"]], missing: ["vip"], unknown: ["other"] },
  ],
  ["vip", ["vip"], { tokens: [], missing: ["vip"], unknown: ["vip"] }],
])("pairs the pasted tokens %j with the groups picked", (text, picked, want) => {
  const got = pastedTokens(text, picked);
  expect({ tokens: [...got.tokens], missing: got.missing, unknown: got.unknown }).toEqual(want);
});
