import type { AdminSchemas } from "@axiom/api";
import { expect, it } from "vitest";
import { groupMove, modelState, withdrawnOf } from "./supplier-account";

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
