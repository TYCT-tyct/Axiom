import { ApiError } from "@axiom/api";
import { expect, it } from "vitest";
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

// A bulk change is one write per user: each has a key of its own made from the dialog's, so sending it again after a lost
// answer replays every write instead of doing any twice. A refusal says nothing was done for that user and the rest go
// on; an answer that is lost stops the run, for the whole to be sent again with the same keys.
it("keeps each refusal with its user and goes on with the rest", async () => {
  const key = "11111111-2222-4333-8444-555555555555";
  const sent: string[] = [];
  const users = [user("a"), user("b"), user("c")];
  const outcome = await applyBulk(users, key, async (u, itemKey) => {
    sent.push(itemKey);
    if (u.id === "b") throw refusal("last_admin");
  });
  expect(ids(outcome.done)).toEqual(["a", "c"]);
  expect(outcome.failed.map((f) => [f.user.id, f.error.code])).toEqual([["b", "last_admin"]]);
  expect(new Set(sent).size).toBe(3);
  expect(sent.every((item) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(item) && item !== key)).toBe(true);
  const again: string[] = [];
  await applyBulk(users, key, async (_, itemKey) => void again.push(itemKey));
  expect(again).toEqual(sent);
});

it("stops at an answer that never came, leaving what was done to the server", async () => {
  const lost = new ApiError(0, null);
  const sent: string[] = [];
  const run = applyBulk([user("a"), user("b"), user("c")], "11111111-2222-4333-8444-555555555555", async (u) => {
    sent.push(u.id);
    if (u.id === "b") throw lost;
  });
  await expect(run).rejects.toBe(lost);
  expect(sent).toEqual(["a", "b"]);
});
