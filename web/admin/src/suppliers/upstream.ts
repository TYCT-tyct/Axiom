import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { linesOf } from "../lines";

type Supplier = AdminSchemas["Supplier"];
type Credential = AdminSchemas["SupplierCredential"];
export type Mode = AdminSchemas["SupplierMode"];

export const modes = ["relay", "direct", "cloud"] as const satisfies readonly Mode[];

// How Axiom reaches a supplier; a server of an earlier release had only relays and does not say.
export const modeOf = (supplier: Pick<Supplier, "mode">): Mode => supplier.mode ?? "relay";

export function detectionOutcome(
  stored: Pick<Supplier, "kind" | "detected_version">,
  probe: Pick<AdminSchemas["Detection"], "kind" | "detected_version">,
) {
  if (!probe.kind) return "unrecognised";
  return probe.kind === stored.kind && probe.detected_version === stored.detected_version ? "same" : "changed";
}

// The upstream list's sections (the design's 一张表分三段): each way in, in the design's order, with its suppliers; only
// the one the filter keeps when it keeps one.
export const sectionsOf = <T extends Pick<Supplier, "mode">>(rows: readonly T[], only: Mode | "all") =>
  modes
    .filter((mode) => only === "all" || only === mode)
    .map((mode) => ({ mode, rows: rows.filter((row) => modeOf(row) === mode) }));

// What each action of the list's selection can be done to, as the API takes it: a sync is of a relay the sync runs
// for (requestSupplierSync), a pause of a supplier taking traffic (setSupplierStatus), and a test of the credentials of
// any supplier that is not gone (testSupplierCredentials). The others are named as left out rather than sent to a 409.
const gone: readonly Supplier["status"][] = ["removing", "removed"];
export const bulkActions = {
  sync: (s: Pick<Supplier, "mode" | "status">) =>
    modeOf(s) === "relay" && ["connecting", "active", "low_balance"].includes(s.status),
  test: (s: Pick<Supplier, "status">) => !gone.includes(s.status),
  pause: (s: Pick<Supplier, "status">) => s.status === "active" || s.status === "low_balance",
  remove: (s: Pick<Supplier, "status">) => !gone.includes(s.status),
} as const;
export type BulkAction = keyof typeof bulkActions;

// What the calls of the last day say of a supplier or a line (getOperationsMonitor's lines, by the last attempt): its
// share of all the calls, and the share of its own that did not fail. Nothing is said of one that had no calls.
// share is unknown (undefined) when the window had no calls at all: a share of nothing is not 0%.
export type Traffic = { calls: number; share?: number; rate?: number; firstTokenMs?: number };

type MonitorLine = AdminSchemas["MonitorLine"];

function add(into: Map<string, { calls: number; failures: number; ms?: number }>, key: string, line: MonitorLine) {
  const was = into.get(key) ?? { calls: 0, failures: 0 };
  into.set(key, { calls: was.calls + line.calls, failures: was.failures + line.failures, ms: line.first_token_ms_p50 });
}

// The share's denominator is every call of the window (calls, the monitor's own count) when it is given: a call that
// never reached a line, or reached one no longer listed, is still traffic, so a supplier's share is of all of it and
// the shares of the suppliers listed need not add up to one. overall is every line's calls and how many succeeded.
export function trafficOf(lines: readonly MonitorLine[], calls?: number) {
  const attributed = lines.reduce((sum, line) => sum + line.calls, 0);
  const total = calls ?? attributed;
  const suppliers = new Map<string, { calls: number; failures: number; ms?: number }>();
  const groups = new Map<string, { calls: number; failures: number; ms?: number }>();
  for (const line of lines) {
    add(suppliers, line.supplier_id, line);
    add(groups, line.group_id, line);
  }
  const traffic = (counted: { calls: number; failures: number; ms?: number } | undefined): Traffic => {
    const calls = counted?.calls ?? 0;
    return {
      calls,
      share: total > 0 ? calls / total : undefined,
      rate: counted && calls > 0 ? (calls - counted.failures) / calls : undefined,
      firstTokenMs: counted?.ms,
    };
  };
  const failures = lines.reduce((sum, line) => sum + line.failures, 0);
  return {
    total,
    overall: traffic({ calls: attributed, failures }),
    ofSupplier: (id: string) => traffic(suppliers.get(id)),
    ofGroup: (id: string) => traffic(groups.get(id)),
  };
}

// A share as a list writes it: a whole percent, or 「—」 when it is not known.
export const percentOf = (share: number | undefined) => (share === undefined ? "—" : `${(share * 100).toFixed(0)}%`);

// Whether calls is at least half of total, in whole calls, so that a sum of shares rounded in floating point cannot
// fall just under the line (the design's 占到一半以上按危险操作处理).
export const halfOrMore = (calls: number, total: number) => total > 0 && calls * 2 >= total;

// A supplier's lines as the list counts them, from its detail: in use is a line routing can pick that has a key to
// call with (a key still being made is none yet, as 全部 Key says); a relay's all is every group it lists, the others'
// the lines taken in. Unknown (undefined) while the detail is not read.
export function lineCounts(detail: Parameters<typeof linesOf>[0][number] | undefined) {
  if (!detail) return undefined;
  const lines = linesOf([detail]);
  const all =
    modeOf(detail.supplier) === "relay" ? detail.groups.filter((group) => group.present).length : lines.length;
  return { inUse: lines.filter((line) => line.usable && !keylessLine(line)).length, all };
}

// What a test of an account's credentials found, by what it means for the account: keys that work, keys whose quota is
// spent (valid, but taking nothing until topped up), keys refused for another cause, and checks with no result.
export function tallyChecks(checks: readonly AdminSchemas["CredentialCheck"][]) {
  const tally = { passed: 0, quota: 0, failed: 0, other: 0 };
  for (const check of checks) {
    if (check.outcome === "passed") tally.passed += 1;
    else if (check.outcome === "failed") tally[check.cause === "quota_exhausted" ? "quota" : "failed"] += 1;
    else tally.other += 1;
  }
  return tally;
}

// The keys pasted into a box, one per line or separated by spaces: each counted once, in the order pasted, with how
// many repeated an earlier one and are skipped.
export function pastedKeys(text: string) {
  const all = text.split(/\s+/).filter(Boolean);
  const keys = [...new Set(all)];
  return { keys, duplicates: all.length - keys.length };
}

// What a service account's JSON key says of itself that is not secret, read as it is pasted; anything else is not one.
export function serviceAccount(text: string): { project: string; email: string } | null {
  try {
    const key: unknown = JSON.parse(text);
    if (typeof key !== "object" || key === null) return null;
    const { project_id, client_email, private_key } = key as Record<string, unknown>;
    return typeof project_id === "string" && typeof client_email === "string" && typeof private_key === "string"
      ? { project: project_id, email: client_email }
      : null;
  } catch {
    return null;
  }
}

// A credential as a list names it: a pasted key by its last four characters, a cloud credential by its region, and a
// relay's key by the supplier's own reference of it.
export function credentialName(credential: Pick<Credential, "last4" | "region" | "upstream_key_ref">) {
  if (credential.last4) return `…${credential.last4}`;
  return credential.region ?? credential.upstream_key_ref;
}

// The address a list writes under a supplier's name: its host, without the scheme or the path.
export const hostOf = (origin: string) => origin.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\/.*$/, "");

// A line in use that has no key to call with (全部 Key's foot): its supplier takes traffic and its group is taken in and
// listed, but the group's key is still to be made or the last try failed. A server that does not say how the key stands
// says nothing of it.
export const keylessLine = ({
  supplier,
  group,
}: {
  supplier: Pick<Supplier, "status">;
  group: Pick<AdminSchemas["SupplierGroup"], "selected" | "present" | "key_state">;
}) =>
  (supplier.status === "active" || supplier.status === "low_balance") &&
  group.selected &&
  group.present &&
  (group.key_state === "pending" || group.key_state === "failed");

// A credential that routing can pick now.
export const usableCredential = (credential: Pick<Credential, "status">) => credential.status === "active";

// One removal request, sent by the account's 移除 and by the list's for each picked account (BulkDialog). It lives here,
// not with the dialogs, so the list's bulk dialogs do not pull every supplier dialog into the pages that show them.
export const sendRemoval = (supplier: Pick<Supplier, "id">, reason: string, key: string) =>
  unwrapChange(
    adminApi.POST("/api/admin/v1/suppliers/{supplier_id}/removal", {
      params: { path: { supplier_id: supplier.id }, header: { "Idempotency-Key": key } },
      body: { reason },
    }),
  );
