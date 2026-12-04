import { runKeyed } from "../bulk-run";
import type { User } from "./user-list";

export type Direction = "off" | "on";

// applyBulk makes the change user by user (bulk-run.ts): the server's refusal of one (the last administrator) leaves the
// others done and is kept with its user; an answer that is lost stops it, for the whole to be sent again with the same keys.
export async function applyBulk(
  targets: readonly User[],
  key: string,
  write: (user: User, key: string) => Promise<unknown>,
) {
  const { done, failed } = await runKeyed(targets, key, (user) => user.id, write);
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
