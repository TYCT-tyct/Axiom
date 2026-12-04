import type { AdminSchemas } from "@axiom/api";
import { expect, it } from "vitest";
import { attemptLine } from "./call-lines";
import { linesOf } from "./lines";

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
  const lines = linesOf(details);
  const endpoints = details.flatMap((detail) => detail.endpoints);
  expect(attemptLine(endpoints, lines, { endpoint_id: "e1" })).toBe("North / vip");
  expect(attemptLine(endpoints, lines, { endpoint_id: "e2" })).toBe("Harbor / b");
  expect(attemptLine(endpoints, lines, { endpoint_id: "gone" })).toBeUndefined();
  expect(attemptLine(endpoints, lines, {})).toBeUndefined();
});
