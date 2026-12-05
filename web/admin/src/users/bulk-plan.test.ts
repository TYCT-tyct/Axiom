import { ApiError } from "@axiom/api";
import { expect, it } from "vitest";
import { planOf, type StoppedRun } from "../bulk-run";
import { applyBulk, planBulk } from "./bulk-plan";
import type { User } from "./user-list";

const user = (id: string, extra: Partial<User> = {}): User =>
  ({
    id,
    account_id: `acct_${id}`,
    site_id: "site_1",
    email: `${id}@example.com`,
    status: "active",
    tier: { id: "tier_1", name: "Default" },
    mfa_enabled: false,
    created_at: "2026-11-01T00:00:00Z",
    sign_in_disabled: false,
    ...extra,
  }) as User;

const ids = (users: readonly User[]) => users.map((u) => u.id);

// Who a bulk stop or restore of sign-in reaches, and why the others are left out (the design's 批量停用会跳过自己; 选中的人
// 都已经是那个状态时只提示一句): the operator themselves, a user whose account is closed, one whose switch the node does
// not report, and one already in the state asked for.
it.each([
  [
    "stops those who may sign in and leaves the operator out",
    "off",
    [user("a"), user("me"), user("b")],
    { targets: ["a", "b"], skipped: { self: 1, deactivated: 0, unknown: 0, same: 0 } },
  ],
  [
    "leaves out the stopped when stopping",
    "off",
    [user("a", { sign_in_disabled: true }), user("b")],
    { targets: ["b"], skipped: { self: 0, deactivated: 0, unknown: 0, same: 1 } },
  ],
  [
    "restores only those whose sign-in is off",
    "on",
    [user("a", { sign_in_disabled: true }), user("b"), user("me", { sign_in_disabled: true })],
    { targets: ["a"], skipped: { self: 1, deactivated: 0, unknown: 0, same: 1 } },
  ],
  [
    "leaves out the closed accounts and the unknown",
    "off",
    [user("a", { deactivated_at: "2026-11-02T00:00:00Z" }), user("b", { sign_in_disabled: undefined })],
    { targets: [], skipped: { self: 0, deactivated: 1, unknown: 1, same: 0 } },
  ],
] as const)("%s", (_, direction, users, want) => {
  const plan = planBulk(users as unknown as User[], direction, "me");
  expect({ targets: ids(plan.targets), skipped: plan.skipped }).toEqual(want);
});

const refusal = (code: string) => new ApiError(409, "req", { body: { error: { code } } });

// A bulk change is one write per user, from a plan made once for the dialog (../bulk-run.ts). A refusal says nothing was
// done for that user and the rest go on; a stop is thrown with the progress and a send again does only the rest.
it("keeps each refusal with its user and goes on with the rest", async () => {
  const plan = planOf<User>([user("a"), user("b"), user("c")]);
  const outcome = await applyBulk(plan, async (u) => {
    if (u.id === "b") throw refusal("last_admin");
  });
  expect(ids(outcome.done)).toEqual(["a", "c"]);
  expect(outcome.failed.map((f) => [f.user.id, f.error.code])).toEqual([["b", "last_admin"]]);
});

it("stops at an answer that never came, naming what was done and what was not sent, and sends the rest under the same keys", async () => {
  const lost = new ApiError(0, null);
  const plan = planOf<User>([user("a"), user("b"), user("c")]);
  const sent: string[] = [];
  let fail = true;
  const write = async (u: User, key: string) => {
    sent.push(`${u.id}:${key}`);
    if (u.id === "b" && fail) throw lost;
  };
  const stopped = await applyBulk(plan, write).catch((error: unknown) => error);
  expect(stopped).toMatchObject({ status: 0 });
  expect(ids((stopped as StoppedRun<User>).done)).toEqual(["a"]);
  expect(ids((stopped as StoppedRun<User>).unsent)).toEqual(["c"]);
  fail = false;
  const outcome = await applyBulk(plan, write);
  expect(ids(outcome.done)).toEqual(["a", "b", "c"]);
  const [a, b, c] = plan.steps.map((step) => step.key);
  expect(sent).toEqual([`a:${a}`, `b:${b}`, `b:${b}`, `c:${c}`]);
});
