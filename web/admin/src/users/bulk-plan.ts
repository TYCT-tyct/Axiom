import type { ApiError } from "@axiom/api";
import { refused } from "@axiom/app";
import type { User } from "./user-list";

export type Direction = "off" | "on";

// The key of the write for the user at an index: the dialog's key with its last twelve digits made the index, so one
// dialog's keys differ from each other and are the same each time the same bulk change is sent again.
const itemKey = (key: string, index: number) => `${key.slice(0, 24)}${index.toString(16).padStart(12, "0")}`;

// applyBulk makes the change user by user, one at a time, so the server's refusal of one (the last administrator) leaves
// the others done and is kept with its user. An answer that is not a refusal leaves it unknown whether that write was
// made, so it stops there and the whole is sent again with the same keys: the writes made are replayed, not repeated.
export async function applyBulk(
  targets: readonly User[],
  key: string,
  write: (user: User, key: string) => Promise<unknown>,
) {
  const done: User[] = [];
  const failed: { user: User; error: ApiError }[] = [];
  for (const [index, user] of targets.entries()) {
    try {
      await write(user, itemKey(key, index));
      done.push(user);
    } catch (error) {
      if (!refused(error)) throw error;
      failed.push({ user, error: error as ApiError });
    }
  }
  return { done, failed };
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
