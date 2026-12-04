import { type AdminSchemas, ApiError } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { planOf, runPlan } from "./bulk";
import { bulkActions, hostOf, keylessLine, sectionsOf } from "./upstream";

type Status = AdminSchemas["SupplierStatus"];
type Mode = AdminSchemas["SupplierMode"];

const refusal = (status: number) =>
  new ApiError(status, null, { body: { error: { code: status === 409 ? "conflict" : "forbidden", message: "no" } } });

describe("a change to several accounts", () => {
  it.each([
    { case: "every one done", answers: ["ok", "ok", "ok"], done: ["a", "b", "c"], refused: [] },
    { case: "one moved under the page", answers: ["ok", 409, "ok"], done: ["a", "c"], refused: ["b"] },
    { case: "one removed, one over the test limit", answers: [404, 429, "ok"], done: ["c"], refused: ["a", "b"] },
  ])("goes on past an account's own refusal: $case", async ({ answers, done, refused }) => {
    const plan = planOf(["a", "b", "c"]);
    const out = await runPlan(
      plan,
      (id) => id,
      async (id) => {
        const answer = answers[["a", "b", "c"].indexOf(id)];
        if (typeof answer === "number") throw refusal(answer);
        return { data: id, replayed: false };
      },
    );
    expect([...out.data.answers.keys()]).toEqual(done);
    expect([...out.data.refused]).toEqual(refused);
  });

  it.each([
    ["a lost session", refusal(401)],
    ["a missing permission", refusal(403)],
    ["no answer", new ApiError(0, null)],
  ])("stops at %s, and sent again sends only the rest under the same keys", async (_, error) => {
    const plan = planOf(["a", "b"]);
    const sent: string[] = [];
    let fail = true;
    const send = async (id: string, key: string) => {
      sent.push(`${id}:${key}`);
      if (id === "b" && fail) throw error;
      return { data: id, replayed: false };
    };
    await expect(runPlan(plan, (id) => id, send)).rejects.toBe(error);
    expect([...plan.answers.keys()]).toEqual(["a"]);
    fail = false;
    await runPlan(plan, (id) => id, send);
    const [a, b] = plan.steps;
    expect(sent).toEqual([`a:${a?.key}`, `b:${b?.key}`, `b:${b?.key}`]);
    expect(new Set(plan.steps.map((step) => step.key)).size).toBe(2);
  });

  it("is a replay only when every request done was one", async () => {
    const replays = [true, false];
    const out = await runPlan(planOf([0, 1]), String, async (n) => ({ data: n, replayed: replays[n] ?? false }));
    expect(out.replayed).toBe(false);
    const all = await runPlan(planOf([0]), String, async () => ({ data: 0, replayed: true }));
    expect(all.replayed).toBe(true);
  });
});

describe("what each action can be done to", () => {
  const statuses: Status[] = [
    "connecting",
    "active",
    "low_balance",
    "needs_attention",
    "paused",
    "removing",
    "removed",
  ];
  it.each([
    ["relay", "sync", ["connecting", "active", "low_balance"]],
    ["direct", "sync", []],
    ["cloud", "sync", []],
    ["cloud", "test", ["connecting", "active", "low_balance", "needs_attention", "paused"]],
    ["direct", "pause", ["active", "low_balance"]],
  ] as const)("a %s account can %s when it is %j", (mode: Mode, action, can) => {
    expect(statuses.filter((status) => bulkActions[action]({ mode, status }))).toEqual(can);
  });
});

it("splits the list into the three ways in, in order, or keeps the one filtered to", () => {
  const rows = [{ mode: "cloud" as const }, { mode: "relay" as const }, {}];
  expect(sectionsOf(rows, "all").map((part) => [part.mode, part.rows.length])).toEqual([
    ["relay", 2],
    ["direct", 0],
    ["cloud", 1],
  ]);
  expect(sectionsOf(rows, "direct").map((part) => part.mode)).toEqual(["direct"]);
});

it.each([
  ["https://api.north.example/v1", "api.north.example"],
  ["http://10.0.0.2:8080", "10.0.0.2:8080"],
  ["api.example", "api.example"],
])("writes %s as its host", (origin, host) => {
  expect(hostOf(origin)).toBe(host);
});

it.each([
  [{ status: "active" }, { selected: true, present: true, key_state: "pending" }, true],
  [{ status: "low_balance" }, { selected: true, present: true, key_state: "failed" }, true],
  [{ status: "active" }, { selected: true, present: true, key_state: "ready" }, false],
  [{ status: "active" }, { selected: true, present: true, key_state: "unavailable" }, false],
  [{ status: "active" }, { selected: true, present: true }, false],
  [{ status: "paused" }, { selected: true, present: true, key_state: "failed" }, false],
  [{ status: "active" }, { selected: false, present: true, key_state: "failed" }, false],
  [{ status: "active" }, { selected: true, present: false, key_state: "failed" }, false],
] as const)("a line of %j in group %j is one without a key: %s", (supplier, group, want) => {
  expect(keylessLine({ supplier, group })).toBe(want);
});
