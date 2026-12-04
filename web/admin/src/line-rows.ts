import type { AdminSchemas } from "@axiom/api";
import type { Line } from "./lines";

type MonitorLine = AdminSchemas["MonitorLine"];

// What a line with no traffic in the window is doing (the board's 备用, 已暂停, 等待检测): waiting for its first check,
// stopped (the supplier or its key cannot be called), or ready and only not picked, which is a standby.
export type Idle = "standby" | "waiting" | "paused";

export function idleOf(line: Line): Idle {
  if (line.supplier.status === "connecting" || line.group.key_state === "pending") {
    return "waiting";
  }
  return line.usable ? "standby" : "paused";
}

// A row of the monitor's table of lines: a line that had calls, or one that had none and says why.
export type LineRow =
  | { key: string; traffic: MonitorLine; line?: undefined; idle?: undefined }
  | { key: string; traffic?: undefined; line: Line; idle: Idle };

// Every line, the ones that took calls first in the order the monitor gave them, then those that did not. A line the
// monitor names whose group is no longer taken in is still a row of its own; a line taken in that has no calls is an idle
// one. Nothing is made up of a session that cannot read the suppliers: it has the lines with calls only.
export function lineRows(traffic: readonly MonitorLine[], lines: readonly Line[]): LineRow[] {
  const seen = new Set(traffic.map((line) => line.group_id));
  return [
    ...traffic.map((line) => ({ key: `${line.supplier_id}:${line.group_id}`, traffic: line })),
    ...lines
      .filter((line) => !seen.has(line.groupId))
      .map((line) => ({ key: `${line.supplier.id}:${line.groupId}`, line, idle: idleOf(line) })),
  ];
}

// How full each line's credentials are now, by the line's group: the calls they hold against the calls they may hold,
// summed over the line's credentials. A line is left out when the sum would be short: not every credential was read
// (read is false), or one of the line's did not come with its count (the node did not give in_flight).
export function concurrencyOf(
  credentials: readonly { group_id: string; in_flight?: number; max_concurrency: number }[],
  read: boolean,
) {
  const by = new Map<string, { used: number; max: number }>();
  if (!read) return by;
  const unknown = new Set<string>();
  for (const credential of credentials) {
    if (credential.in_flight === undefined) unknown.add(credential.group_id);
    const own = by.get(credential.group_id) ?? { used: 0, max: 0 };
    by.set(credential.group_id, {
      used: own.used + (credential.in_flight ?? 0),
      max: own.max + credential.max_concurrency,
    });
  }
  for (const group of unknown) by.delete(group);
  return by;
}

// How many lines took no calls in the window: what the dashboard's table says it leaves out.
export const idleCount = (traffic: readonly MonitorLine[], lines: readonly Line[]) =>
  lines.length - lines.filter((line) => traffic.some((one) => one.group_id === line.groupId)).length;
