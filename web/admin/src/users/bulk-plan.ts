import { outcomeOf, type Plan, runPlan } from "../bulk-run";
import type { User } from "./user-list";

export type Direction = "off" | "on";

const idOf = (user: User) => user.id;

// applyBulk makes the change user by user from a plan made once for its dialog (bulk-run.ts): the server's refusal of one
// (the last administrator) leaves the others done and is kept with its user; a stop is thrown with the progress, for the
// whole to be sent again under the same keys.
export async function applyBulk(plan: Plan<User, unknown>, write: (user: User, key: string) => Promise<unknown>) {
  await runPlan(plan, idOf, (user, key) => write(user, key).then(() => ({ data: undefined, replayed: false })));
  const { done, failed } = outcomeOf(plan, idOf);
  return { done: done.map(({ item }) => item), failed: failed.map(({ item, error }) => ({ user: item, error })) };
}

// What a bulk stop (off) or restore (on) of sign-in does to the users picked: those it reaches, and a count of those it
// leaves out by reason. The operator's own switch is refused by the server (409 self_change), a closed account cannot be
// switched, a node that does not report the switch leaves its state unknown, and a user already in the state asked for
// needs nothing.
export function planBulk(users: readonly User[], direction: Direction, selfId: string) {
  const skipped = { self: 0, deactivated: 0, unknown: 0, same: 0 };
  const targets = users.filter((user) => {
    const reason = skipReason(user, direction, selfId);
    if (reason) skipped[reason] += 1;
    return reason === undefined;
  });
  return { targets, skipped };
}

function skipReason(user: User, direction: Direction, selfId: string) {
  if (user.id === selfId) return "self";
  if (user.deactivated_at) return "deactivated";
  if (user.sign_in_disabled === undefined) return "unknown";
  return user.sign_in_disabled === (direction === "off") ? "same" : undefined;
}
