import { expect, it } from "vitest";
import { capabilities, holds } from "./role-matrix";

it("gives the admin every capability, and each other role only what the baseline migration gave it", () => {
  expect(holds("admin", ["users.manage", "credits.grant", "sites.manage", "platform_grants.manage"])).toBe(true);
  expect(holds("support", ["users.view", "calls.search"])).toBe(true);
  expect(holds("support", ["credits.grant"])).toBe(false);
  expect(holds("finance", ["calls.search"])).toBe(false);
  expect(holds("viewer", ["suppliers.view", "catalog.view", "pricing.view"])).toBe(true);
  expect(holds("viewer", ["pricing.manage"])).toBe(false);
});

it("ticks support's call search and the viewer's supply reads, which no line of the design's names", () => {
  const line = (key: string) => capabilities.find((capability) => capability.key === key)?.needs ?? ["missing"];
  expect(holds("support", line("calls"))).toBe(true);
  expect(holds("viewer", line("supply"))).toBe(true);
  expect(holds("support", line("manageUsers"))).toBe(false);
});
