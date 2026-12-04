import type { AdminSchemas } from "@axiom/api";

type Approval = AdminSchemas["OperationsApproval"];
type Money = AdminSchemas["Money"];

// The states a page can narrow the list by (api/admin.yaml OperationsApprovalState).
const approvalStates = ["pending", "approved", "rejected", "expired", "canceled"] as const;

// approvalState is the state in the address, or nothing: anything else does not narrow.
export function approvalState(value: unknown) {
  return approvalStates.find((state) => state === value);
}

// decidable says whether the owner can still decide, as the server says by the clock it checks a decision against. A
// node older than that answer does not say: a pending one is offered, and the server refuses a lapsed one with a
// conflict.
export function decidable(approval: Approval) {
  return approval.decidable ?? approval.state === "pending";
}

// The caps a transfer was weighed against when the agent asked (internal/operations capDetail): each window's use
// before this one, its autonomous limit and its hard one, all in the cap's currency. A summary that lacks any of it, as
// an operation that moves no money does, has none.
export type CapLimits = {
  amount: Money;
  single: { max: Money; hard: Money };
  daily: { used: Money; max: Money; hard: Money };
  weekly: { used: Money; max: Money; hard: Money };
  objectDaily: { used: Money; max: Money };
  count: { used: number; max: number };
  paused: boolean;
  // The revision of the cap policy the server weighed it against.
  rev?: number;
};

export const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const integerText = (value: unknown) => (typeof value === "string" && /^\d+$/.test(value) ? value : undefined);
export const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) ? value : undefined);

// complete is values when every one of them was read, and nothing otherwise.
export function complete<T extends Record<string, unknown>>(
  values: T,
): { [K in keyof T]: NonNullable<T[K]> } | undefined {
  return Object.values(values).every((value) => value !== undefined)
    ? (values as { [K in keyof T]: NonNullable<T[K]> })
    : undefined;
}

export function capOf(summary: unknown): CapLimits | undefined {
  const cap = record(record(summary)?.cap);
  const currency = cap?.currency;
  if (!cap || typeof currency !== "string") {
    return undefined;
  }
  const money = (key: string): Money | undefined => {
    const amount = integerText(cap[key]);
    return amount === undefined ? undefined : { amount, currency };
  };
  const v = complete({
    amount: money("amount"),
    single: money("single_max"),
    hardSingle: money("hard_single_max"),
    dailyUsed: money("daily_used"),
    daily: money("daily_max"),
    hardDaily: money("hard_daily_max"),
    weeklyUsed: money("weekly_used"),
    weekly: money("weekly_max"),
    hardWeekly: money("hard_weekly_max"),
    objectUsed: money("object_daily_used"),
    object: money("object_daily_max"),
    countUsed: count(cap.daily_count),
    countMax: count(cap.daily_count_max),
  });
  return (
    v && {
      amount: v.amount,
      single: { max: v.single, hard: v.hardSingle },
      daily: { used: v.dailyUsed, max: v.daily, hard: v.hardDaily },
      weekly: { used: v.weeklyUsed, max: v.weekly, hard: v.hardWeekly },
      objectDaily: { used: v.objectUsed, max: v.object },
      count: { used: v.countUsed, max: v.countMax },
      paused: cap.paused === true,
      rev: count(cap.policy_rev),
    }
  );
}

// The price envelope a sale price was weighed against (internal/operations envelopeDetail), in basis points and counts.
// change is null when the move cannot be measured as a ratio, margin when the cost is unknown: either sends it to the
// owner.
export type EnvelopeLimits = {
  change: number | null;
  margin: number | null;
  minMargin: number;
  modelChange: { used: number; max: number };
  changes: { used: number; max: number };
  models: { used: number; max: number };
  movedToday: boolean;
  rev?: number;
};

export function envelopeOf(summary: unknown): EnvelopeLimits | undefined {
  const e = record(record(summary)?.envelope);
  if (!e) {
    return undefined;
  }
  // null is a measurement that could not be made, which complete keeps; a missing or malformed one it does not.
  const measured = (value: unknown) => (value === null ? ({ none: true } as const) : count(value));
  const v = complete({
    change: measured(e.change_bps),
    margin: measured(e.margin_bps),
    minMargin: count(e.min_margin_bps),
    modelUsed: count(e.model_change_used),
    modelMax: count(e.model_daily_change_bps),
    changesUsed: count(e.daily_changes_used),
    changesMax: count(e.daily_changes),
    modelsUsed: count(e.daily_models_used),
    modelsMax: count(e.daily_models),
  });
  const bps = (value: number | { none: true }) => (typeof value === "number" ? value : null);
  return (
    v && {
      change: bps(v.change),
      margin: bps(v.margin),
      minMargin: v.minMargin,
      modelChange: { used: v.modelUsed, max: v.modelMax },
      changes: { used: v.changesUsed, max: v.changesMax },
      models: { used: v.modelsUsed, max: v.modelsMax },
      movedToday: e.model_moved_today === true,
      rev: count(e.rev),
    }
  );
}

// What a decision did, read from the answer rather than from what the dialog opened for: the target may have changed
// since the agent asked (the approval stands and the operation ends rejected with the target's code), and the
// credential that asked may be gone (nothing ran; both end canceled).
export type Outcome = "done" | "refused" | "canceled" | "rejected" | "other";

export function outcomeOf(approval: Approval): Outcome {
  switch (approval.state) {
    case "approved":
      if (approval.operation_state === "succeeded") {
        return "done";
      }
      return approval.operation_state === "rejected" ? "refused" : "other";
    case "canceled":
      return "canceled";
    case "rejected":
      return "rejected";
    default:
      return "other";
  }
}

// The rows of the cap and envelope tables, and the reason the server gives (api/admin.yaml OperationsApprovalReason)
// for each limit a proposal goes over: the server decides them, the page only names them.
export type CapLimit = "single" | "daily" | "weekly" | "objectDaily" | "count";
export type EnvelopeLimit = "unmeasured" | "unknownCost" | "margin" | "modelChange" | "changes" | "models";
export type Reason =
  | { kind: "always" | "paused" | "unknown" }
  | { kind: "cap"; limit: CapLimit }
  | { kind: "envelope"; limit: EnvelopeLimit };

const reasons: Record<AdminSchemas["OperationsApprovalReason"]["code"], Reason> = {
  always: { kind: "always" },
  cap_paused: { kind: "paused" },
  cap_single: { kind: "cap", limit: "single" },
  cap_daily: { kind: "cap", limit: "daily" },
  cap_weekly: { kind: "cap", limit: "weekly" },
  cap_object_daily: { kind: "cap", limit: "objectDaily" },
  cap_daily_count: { kind: "cap", limit: "count" },
  envelope_unmeasured_change: { kind: "envelope", limit: "unmeasured" },
  envelope_unknown_cost: { kind: "envelope", limit: "unknownCost" },
  envelope_min_margin: { kind: "envelope", limit: "margin" },
  envelope_model_daily_change: { kind: "envelope", limit: "modelChange" },
  envelope_daily_changes: { kind: "envelope", limit: "changes" },
  envelope_daily_models: { kind: "envelope", limit: "models" },
};

// reasonsOf is why the approval waited for the owner, as the server gave it; a code from a later server is unknown.
// Nothing when an older node asked for it without them: the page cannot tell, and says so.
export function reasonsOf(approval: Approval): Reason[] | undefined {
  return approval.reasons?.map(({ code }) => reasons[code] ?? { kind: "unknown" });
}

// capOver and envelopeOver are the limits the server says a proposal went over: the rows its tables mark.
export const capOver = (approval: Approval) =>
  new Set((reasonsOf(approval) ?? []).flatMap((reason) => (reason.kind === "cap" ? [reason.limit] : [])));
export const envelopeOver = (approval: Approval) =>
  new Set((reasonsOf(approval) ?? []).flatMap((reason) => (reason.kind === "envelope" ? [reason.limit] : [])));

// Who or what an approval acts on, in the words the server read when the agent asked: an account, or the account an
// order to refund is of, by its name and its owner's email, a supplier by its name, a model by its public name or slug. An approval asked on an older node may
// have none of them; the page shows the ID alone then.
export function targetName(approval: Approval): { name: string; detail?: string } | undefined {
  const summary = record(approval.summary);
  const text = (key: string) => (typeof summary?.[key] === "string" && summary[key] !== "" ? summary[key] : undefined);
  const names: Record<string, [string | undefined, string | undefined]> = {
    account: [text("account"), text("email")],
    order: [text("account"), text("email")],
    supplier: [text("supplier"), undefined],
    model: [text("name") ?? text("slug"), text("name") ? text("slug") : undefined],
  };
  const [name, detail] = names[approval.target.kind] ?? [undefined, undefined];
  return name ? { name, detail: detail === name ? undefined : detail } : undefined;
}

// A price item a publication sets, beside what it is now and what it costs, per unit of the site's currency.
export type PriceRow<I extends string> = { item: I; current?: string; proposed?: string; cost?: string };

const rates = (value: unknown) => {
  const r = record(value);
  return r && Object.values(r).every((price) => typeof price === "string") ? (r as Record<string, string>) : undefined;
};

// priceRows is each item whose price the publication changes, in the order of items: one priced now and not after,
// or the other way, changes too. Nothing is shown when the summary has no proposed prices (an older node).
export function priceRows<I extends string>(summary: unknown, items: readonly I[]): PriceRow<I>[] | undefined {
  const s = record(summary);
  const proposed = rates(s?.proposed);
  if (!proposed) {
    return undefined;
  }
  const current = rates(s?.current) ?? {};
  const cost = rates(s?.cost) ?? {};
  return items
    .filter((item) => (item in proposed || item in current) && proposed[item] !== current[item])
    .map((item) => ({ item, current: current[item], proposed: proposed[item], cost: cost[item] }));
}

// minutesLeft is how many whole minutes an open approval has before it expires, at least 0.
export function minutesLeft(approval: Approval, now: number) {
  return Math.max(0, Math.floor((Date.parse(approval.expires_at) - now) / 60_000));
}

export type Level = "low" | "medium" | "high";

// How risky an approval is, from the two things the server gives: its class and why it waited. A class that moves money
// out or takes something away is high; a sale price is medium; a grant or a day-to-day change is low only when the one
// thing it waited for is that its class always waits. Any other reason (a limit it went over, one a later server added),
// none given (an older node), or a class this page does not know is not low: what is not known to be small is not
// treated as small.
const highClasses: ReadonlySet<string> = new Set(["delisting", "top_up", "refund"]);
const lowClasses: ReadonlySet<string> = new Set(["gift", "routine"]);

export function levelOf(approval: Approval): Level {
  if (highClasses.has(approval.risk)) return "high";
  if (!lowClasses.has(approval.risk)) return "medium";
  const reasons = approval.reasons ?? [];
  return reasons.length > 0 && reasons.every(({ code }) => code === "always") ? "low" : "medium";
}

// Two approvals are of one kind when the same tool asks for the same class of operation.
export const kindOf = (approval: Approval) => `${approval.risk}:${approval.tool}`;

// planBatch is what approving the picked ones together does: only those that are in the list as it stands, pending, still
// decidable and low risk, and of the kind of the first of them in the list's order. mixed says some picked one was left
// out for being of another kind, so the page can refuse rather than approve a part of what was asked.
export function planBatch(rows: readonly Approval[], picked: ReadonlySet<string>) {
  const chosen = rows.filter(
    (one) => picked.has(one.id) && one.state === "pending" && decidable(one) && levelOf(one) === "low",
  );
  const first = chosen[0];
  const targets = first ? chosen.filter((one) => kindOf(one) === kindOf(first)) : [];
  return { targets, mixed: targets.length !== chosen.length };
}

// waitingFigure is how many of the approvals read still wait for a decision, and whether that is a floor because more
// pages exist; nothing before any page was read, so a count is never made of what is still loading.
export function waitingFigure(rows: readonly Approval[] | undefined, more: boolean) {
  return rows && { count: rows.filter(decidable).length, atLeast: more };
}

type Credential = AdminSchemas["OperationsCredential"];

// agentStatus is what the credentials say of the operations agent: it can act while one is neither revoked nor expired,
// and its last request is the latest any of them was used. With more credentials than were read, neither is known.
export function agentStatus(credentials: readonly Credential[] | undefined, more: boolean, now: number) {
  if (!credentials || more) return { kind: "unknown" } as const;
  if (!credentials.some((one) => !one.revoked_at && Date.parse(one.expires_at) > now)) {
    return { kind: "none" } as const;
  }
  const used = credentials.flatMap((one) => (one.last_used_at ? [one.last_used_at] : []));
  const last = used.reduce<string | undefined>(
    (a, b) => (a === undefined || Date.parse(b) > Date.parse(a) ? b : a),
    undefined,
  );
  return { kind: "active", last } as const;
}
