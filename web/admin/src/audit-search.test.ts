import { expect, it } from "vitest";
import { auditMatches, auditTarget } from "./audit-search";

const entry = (rest: Record<string, string>) => ({ action: "pricing.publish", actor_kind: "user", ...rest });

// The log is searched over what is loaded: the action as it reads and as it is named, the object and the reason; and it
// is told apart by who made the change.
it.each([
  { case: "nothing asked", text: "", who: "all", entry: entry({}), want: true },
  { case: "the action as it reads", text: "发布", who: "all", entry: entry({}), want: true },
  { case: "the action's own name, any case", text: "PRICING", who: "all", entry: entry({}), want: true },
  { case: "the object's kind", text: "model", who: "all", entry: entry({ target_kind: "model" }), want: true },
  { case: "the object's ID", text: "ab12", who: "all", entry: entry({ target_id: "00ab12ff" }), want: true },
  { case: "the object's name", text: "key", who: "all", entry: entry({ target_name: "Production Key" }), want: true },
  { case: "the reason", text: "调价", who: "all", entry: entry({ reason: "按汇率调价" }), want: true },
  { case: "text found nowhere", text: "refund", who: "all", entry: entry({ reason: "x" }), want: false },
  { case: "a person's change asked for people", text: "", who: "user", entry: entry({}), want: true },
  {
    case: "an agent's change asked for people",
    text: "",
    who: "user",
    entry: entry({ actor_kind: "operations_agent" }),
    want: false,
  },
  {
    case: "an agent's change asked for agents",
    text: "",
    who: "operations_agent",
    entry: entry({ actor_kind: "operations_agent" }),
    want: true,
  },
  {
    case: "a job's change asked for agents",
    text: "",
    who: "operations_agent",
    entry: entry({ actor_kind: "system" }),
    want: false,
  },
  {
    case: "text and who together",
    text: "发布",
    who: "user",
    entry: entry({ actor_kind: "operations_agent" }),
    want: false,
  },
] as const)("keeps an entry for $case: $want", ({ text, who, entry, want }) => {
  expect(auditMatches(entry, text, who, "发布售价")).toBe(want);
});

it.each([
  [{ target_name: "My key", target_kind: "key", target_id: "abc" }, "My key"],
  [{ target_kind: "key", target_id: "abc" }, "key abc"],
  [{ target_id: "abc" }, "abc"],
  [{}, ""],
] as const)("shows the recorded name or the available identifier", (fields, wanted) => {
  expect(auditTarget(fields)).toBe(wanted);
});
