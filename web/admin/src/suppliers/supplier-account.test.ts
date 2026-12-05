import type { AdminSchemas } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { accountNames, groupMove, modelState, withdrawnOf } from "./supplier-account";

type Group = AdminSchemas["SupplierGroup"];
const group = (over: Partial<Group>): Group => ({
  id: "g",
  upstream_ref: "g",
  name: "g",
  ratio: "1",
  selected: false,
  present: true,
  ...over,
});

it.each([
  ["a new group with no token is connected", group({ key_state: "pending" }), false, "on", "connect"],
  ["a group taken in before is switched back on", group({ key_state: "ready" }), true, "on", "resume"],
  ["a group that needs no key is switched on", group({ key_state: "unavailable" }), false, "on", "resume"],
  ["an earlier node's group is switched on", group({}), false, "on", "resume"],
  ["a group in use is left on", group({ selected: true }), true, "on", undefined],
  ["a group no longer listed is not taken in", group({ present: false, key_state: "pending" }), false, "on", undefined],
  ["a group in use is switched off", group({ selected: true }), true, "off", "pause"],
  ["a group not in use is left off", group({}), false, "off", undefined],
] as const)("%s", (_, g, token, to, want) => {
  expect(groupMove(g, token, to)).toBe(want);
});

it.each([
  [{ pile: "review" }, "unmatched"],
  [{ pile: "known" }, "unlisted"],
  [{ pile: "outdated" }, "outdated"],
  [{ pile: "listed", endpoint_id: "on" }, "inRoute"],
  [{ pile: "listed", endpoint_id: "off" }, "listedOff"],
  [{ pile: "listed" }, "listedOff"],
  [{ pile: "listed", endpoint_id: "unknown" }, "listedOff"],
  [{ pile: "listed", endpoint_id: "unpriced" }, "listedOff"],
] as const)("a name %j is %s", (row, want) => {
  const endpoint = (id: string, enabled: boolean): [string, AdminSchemas["SupplierEndpoint"]] => [
    id,
    { id, group_id: "g", model_id: "m", upstream_name: "n", formats: ["chat"], cost_state: "known", enabled },
  ];
  const endpoints = new Map([
    endpoint("on", true),
    endpoint("off", false),
    ["unpriced", { ...endpoint("unpriced", true)[1], cost_state: "unknown" }] as [
      string,
      AdminSchemas["SupplierEndpoint"],
    ],
  ]);
  expect(modelState(row, endpoints)).toBe(want);
});

it("names the endpoints no listed name points at as withdrawn", () => {
  const endpoint = (id: string): AdminSchemas["SupplierEndpoint"] => ({
    id,
    group_id: "g",
    model_id: "m",
    upstream_name: id,
    formats: ["chat"],
    cost_state: "known",
    enabled: true,
  });
  const rows = withdrawnOf([{ endpoint_id: "a" }, {}], [endpoint("a"), endpoint("b")]);
  expect(rows.map((row) => [row.upstream_name, row.endpoint_id])).toEqual([["b", "b"]]);
});

// The four piles are read one after another, so a name moved between them meanwhile is in two reads at once.
describe("the names of an account", () => {
  const name = (group: string, upstream: string, over: Partial<AdminSchemas["SupplierModel"]>) => ({
    group_id: group,
    upstream_name: upstream,
    formats: ["chat"] as AdminSchemas["SupplierModel"]["formats"],
    pile: "known" as const,
    first_seen_at: "",
    ...over,
  });
  const endpoint = (id: string, enabled: boolean): AdminSchemas["SupplierEndpoint"] => ({
    id,
    group_id: "g1",
    model_id: "m",
    upstream_name: "gpt",
    formats: ["chat"],
    cost_state: "known",
    enabled,
  });

  it.each([
    ["not listed read first, in routing after", [{ pile: "known" }, { pile: "listed", endpoint_id: "on" }], "inRoute"],
    ["in routing read first, not listed after", [{ pile: "listed", endpoint_id: "on" }, { pile: "known" }], "inRoute"],
    ["unmatched, then listed but off", [{ pile: "review" }, { pile: "listed", endpoint_id: "off" }], "listedOff"],
    ["listed but off beats not listed", [{ pile: "listed", endpoint_id: "off" }, { pile: "known" }], "listedOff"],
  ] as const)("shows a name read twice once, in its most advanced state: %s", (_, piles, want) => {
    const rows = accountNames(
      piles.map((over) => name("g1", "gpt", over)),
      [endpoint("on", true), endpoint("off", false)],
    );
    expect(rows.map((row) => row.state)).toEqual([want]);
  });

  it("tells names of the same name in two groups apart, and keeps each name's own row", () => {
    const rows = accountNames(
      [name("g1", "gpt", {}), name("g2", "gpt", {}), name("g1", "claude", { pile: "review" })],
      [],
    );
    expect(rows.map((row) => `${row.group_id}/${row.upstream_name}:${row.state}`)).toEqual([
      "g1/gpt:unlisted",
      "g2/gpt:unlisted",
      "g1/claude:unmatched",
    ]);
  });

  it("puts a withdrawn endpoint above the same name read before it was listed, and none twice", () => {
    const rows = accountNames([name("g1", "gpt", {})], [endpoint("on", true)]);
    expect(rows.map((row) => [row.upstream_name, row.state, row.endpoint_id])).toEqual([["gpt", "withdrawn", "on"]]);
  });
});
