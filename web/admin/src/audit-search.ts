import type { AdminSchemas } from "@axiom/api";

type Entry = AdminSchemas["AuditEntry"];

// Who made a change, as the log's segment tells them apart (操作日志: 人、运营 agent): a person signed in, or an operations
// credential. A job of ours or a management key is in the log, and under 全部 only.
export const actors = ["all", "user", "operations_agent"] as const;
export type Actors = (typeof actors)[number];

export function auditTarget(entry: Entry): string {
  return entry.target_name || [entry.target_kind, entry.target_id].filter(Boolean).join(" ");
}

// Whether a loaded entry is one the search and the segment ask for. The text is looked for, in any case, in the action as
// it reads (label), its own name, the object's kind and ID, and the reason. The API has no free-text search, so this
// narrows what is loaded and no more.
export function auditMatches(entry: Entry, text: string, who: Actors, label: string): boolean {
  if (who !== "all" && entry.actor_kind !== who) return false;
  const needle = text.trim().toLowerCase();
  return (
    !needle ||
    [label, entry.action, entry.target_name, entry.target_kind, entry.target_id, entry.reason].some((field) =>
      field?.toLowerCase().includes(needle),
    )
  );
}
