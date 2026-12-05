import type { AdminSchemas } from "@axiom/api";
import { expect, it } from "vitest";
import { attemptLine } from "./call-lines";

type Supplier = AdminSchemas["Supplier"];

const supplier = (name: string): Supplier => ({
  id: name,
  name,
  kind: "newapi",
  origin: "https://example.com",
  upstream_account: "ops",
  native_unit: "usd",
  settlement_currency: "USD",
  status: "active",
});

const group = (name: string) => ({
  id: `${name}-id`,
  upstream_ref: name,
  name,
  ratio: "1",
  selected: true,
  present: true,
});

const endpoint = (id: string, groupName: string) => ({
  id,
  group_id: `${groupName}-id`,
  model_id: "m",
  upstream_name: "x",
  formats: ["chat" as const],
  cost_state: "known" as const,
  enabled: true,
});

// The route of a call names each line by its supplier and group, which an attempt reaches through its endpoint.
it("names the line an attempt went to by its supplier and group", () => {
  const details = [
    { supplier: supplier("North"), groups: [group("vip")], endpoints: [endpoint("e1", "vip")] },
    { supplier: supplier("Harbor"), groups: [group("a"), group("b")], endpoints: [endpoint("e2", "b")] },
  ];
  expect(attemptLine(details, { endpoint_id: "e1" })).toBe("North / vip");
  expect(attemptLine(details, { endpoint_id: "e2" })).toBe("Harbor / b");
  expect(attemptLine(details, { endpoint_id: "gone" })).toBeUndefined();
  expect(attemptLine(details, {})).toBeUndefined();
});

// A call made before its group was taken out is still told by the group the supplier's detail gives the endpoint.
it("names the group of an attempt even when the group is no longer taken in", () => {
  const out = { ...group("old"), selected: false };
  const details = [{ supplier: supplier("North"), groups: [out], endpoints: [endpoint("e1", "old")] }];
  expect(attemptLine(details, { endpoint_id: "e1" })).toBe("North / old");
});
