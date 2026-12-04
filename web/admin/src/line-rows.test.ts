import type { AdminSchemas } from "@axiom/api";
import { expect, it } from "vitest";
import { concurrencyOf, idleCount, idleOf, lineRows } from "./line-rows";
import { linesOf } from "./lines";

type Supplier = AdminSchemas["Supplier"];
type Group = AdminSchemas["SupplierGroup"];

const supplier = (name: string, status: Supplier["status"] = "active"): Supplier => ({
  id: name,
  name,
  kind: "newapi",
  origin: "https://example.com",
  upstream_account: "ops",
  native_unit: "usd",
  settlement_currency: "USD",
  status,
});

const group = (name: string, rest: Partial<Group> = {}): Group => ({
  id: `${name}-id`,
  upstream_ref: name,
  name,
  ratio: "1",
  selected: true,
  present: true,
  ...rest,
});

const traffic = (supplierId: string, groupName: string) => ({
  supplier_id: supplierId,
  group_id: `${groupName}-id`,
  calls: 10,
  failures: 0,
});

// A line with no calls says what it is: ready and not picked, not yet checked, or stopped.
it.each([
  { case: "ready", status: "active", rest: { key_state: "ready" }, want: "standby" },
  { case: "a supplier not yet read", status: "connecting", rest: {}, want: "waiting" },
  { case: "a key still being made", status: "active", rest: { key_state: "pending" }, want: "waiting" },
  { case: "a paused supplier", status: "paused", rest: {}, want: "paused" },
  { case: "a key that failed", status: "active", rest: { key_state: "failed" }, want: "paused" },
] as const)("calls a line with $case $want", ({ status, rest, want }) => {
  const [line] = linesOf([{ supplier: supplier("S", status), groups: [group("g", rest)] }]);
  expect(line && idleOf(line)).toBe(want);
});

it("lists the lines with calls first, then every other line taken in", () => {
  const lines = linesOf([
    { supplier: supplier("A"), groups: [group("a1"), group("a2")] },
    { supplier: supplier("B", "paused"), groups: [group("b1")] },
  ]);
  const rows = lineRows([traffic("A", "a2"), traffic("Gone", "x")], lines);
  expect(rows.map((row) => [row.key, row.idle])).toEqual([
    ["A:a2-id", undefined],
    ["Gone:x-id", undefined],
    ["A:a1-id", "standby"],
    ["B:b1-id", "paused"],
  ]);
  expect(idleCount([traffic("A", "a2")], lines)).toBe(2);
});

// How full a line is: the calls its credentials hold against what they may hold, summed. A sum over some of the
// credentials, or one that has a credential whose count the node did not give, says nothing rather than a smaller number.
it.each([
  {
    case: "every credential read and counted",
    read: true,
    credentials: [
      { group_id: "a", in_flight: 2, max_concurrency: 5 },
      { group_id: "a", in_flight: 1, max_concurrency: 5 },
      { group_id: "b", in_flight: 0, max_concurrency: 3 },
    ],
    want: { a: { used: 3, max: 10 }, b: { used: 0, max: 3 } },
  },
  {
    case: "a credential with no count",
    read: true,
    credentials: [
      { group_id: "a", in_flight: 2, max_concurrency: 5 },
      { group_id: "a", max_concurrency: 5 },
      { group_id: "b", in_flight: 1, max_concurrency: 3 },
    ],
    want: { b: { used: 1, max: 3 } },
  },
  {
    case: "credentials not all read",
    read: false,
    credentials: [{ group_id: "a", in_flight: 2, max_concurrency: 5 }],
    want: {},
  },
])("sums concurrency over $case", ({ read, credentials, want }) => {
  expect(Object.fromEntries(concurrencyOf(credentials, read))).toEqual(want);
});

it("has only the lines with calls when no line is known", () => {
  expect(lineRows([traffic("A", "a1")], []).map((row) => row.key)).toEqual(["A:a1-id"]);
  expect(idleCount([traffic("A", "a1")], [])).toBe(0);
});
