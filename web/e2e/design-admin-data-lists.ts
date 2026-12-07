import type { AdminState } from "./admin-data.ts";
import { useDiscrepancies } from "./admin-finance-api.ts";
import { pad, type Schemas, uuid } from "./admin-fixtures.ts";
import { useMonitor } from "./admin-monitor-api.ts";
import { approvalsOf } from "./admin-operations.ts";
import { useAlertEvents } from "./admin-policies-api.ts";
import { subscriptionsOf } from "./admin-subscriptions-api.ts";
import { at, type BoardData, boardAccount, boardNow, boardUsers, money } from "./design-admin-data.ts";
import { boardAgent } from "./design-admin-data-settings.ts";
import { userId } from "./mock-auth.ts";

// The board's demo data for the admin's list pages (design/admin-lists-rulings.ts), one adapter per API shape, as
// design-admin-data.ts does for the users and accounts.

// boardRoles is boardUsers with the board's own person (AD.me, 林知远) as the session's user, so their row's 修改 is the
// greyed one, as on the board.
export function boardRoles(state: AdminState, ad: BoardData) {
  boardUsers(state, ad);
  const me = state.users.find((user) => user.email === (ad.me as { e: string }).e);
  if (me) me.id = userId(state.account);
}

type BoardPlan = { n: string; price: string; quota: string; win: number; term: number; holders: number };

// boardPlanCards puts the board's plans (订阅管理, 套餐) in place of the mocked ones, in the yuan they are priced in, and
// as many active subscriptions to each as the board's holders, which the summary counts and shares out. Every plan is on
// sale, as the page lists the plans on sale by default.
export function boardPlanCards(state: AdminState, ad: BoardData) {
  const store = subscriptionsOf(state);
  const [base] = store.plans;
  const [held] = [...store.subscriptions.values()].flat();
  if (!base || !held) throw new Error("the mocked subscriptions have no plan or subscription to copy");
  const plans = ad.plans as unknown as BoardPlan[];
  store.plans = plans.map((plan, i) => ({
    ...base,
    id: `${base.id.slice(0, -1)}${i + 1}`,
    name: plan.n,
    price: money(plan.price),
    quota: money(`¥${plan.quota}`).amount,
    window_seconds: plan.win,
    term_seconds: plan.term,
    active: true,
  }));
  store.subscriptions = new Map([
    [
      held.account_id,
      store.plans.flatMap((plan, i) =>
        Array.from({ length: plans[i]?.holders ?? 0 }, (_, n) => ({
          ...held,
          id: `${held.id}-${i}-${n}`,
          plan_id: plan.id,
        })),
      ),
    ],
  ]);
}

type BoardSubscription = { id: string; acct: string; plan: string; quota: number; used: number; until: string };

export function boardSubscriptions(state: AdminState, ad: BoardData) {
  boardPlanCards(state, ad);
  const store = subscriptionsOf(state);
  store.subscriptions.clear();
  for (const row of ad.subs as unknown as BoardSubscription[]) {
    const plan = store.plans.find((one) => one.name === row.plan);
    if (!plan) throw new Error(`the board has no plan named ${row.plan}`);
    const ends = Date.parse(at(row.until));
    const starts = ends - plan.term_seconds * 1000;
    const window = plan.window_seconds * 1000;
    const index = Math.floor((Math.min(boardNow.getTime(), ends - 1) - starts) / window);
    const instant = (ms: number) => new Date(ms).toISOString();
    const account = boardAccount(row.acct);
    const quota = money(String(row.quota)).amount;
    const used = money(String(row.used)).amount;
    const sub: Schemas["Subscription"] = {
      id: uuid(22, Number(row.id.slice(1))),
      account_id: account,
      plan_id: plan.id,
      plan_name: plan.name,
      state: ends > boardNow.getTime() ? "active" : "expired",
      starts_at: instant(starts),
      created_at: instant(starts),
      ends_at: instant(ends),
      current_window: {
        seq: index + 1,
        starts_at: instant(starts + index * window),
        ends_at: instant(starts + (index + 1) * window),
        quota,
        used,
        reserved: "0",
        remaining: String(BigInt(quota) - BigInt(used)),
      },
    };
    store.subscriptions.set(account, [...(store.subscriptions.get(account) ?? []), sub]);
  }
}

type BoardOrder = Record<"id" | "acct" | "amt" | "via" | "mer" | "st" | "at" | "credit", string>;
const orderStates: Record<string, Schemas["PaymentOrderState"]> = {
  已支付: "paid",
  已退款: "refunded",
  待支付: "pending",
  已关闭: "expired",
};

const orderId = (id: string) => `ord_${id.slice(1).padStart(26, "0")}` as Schemas["OrderId"];
const minorUnits = (credits: Schemas["Money"]): Schemas["PayAmount"] => ({
  amount: String(BigInt(credits.amount) / 10_000_000n),
  currency: credits.currency,
});

export function boardOrders(state: AdminState, ad: BoardData) {
  state.orders = (ad.orders as unknown as BoardOrder[]).map((row) => {
    const credits = money(row.amt);
    const total = minorUnits(credits);
    return {
      id: orderId(row.id),
      account_id: boardAccount(row.acct),
      merchant_name: row.mer,
      method: row.via,
      state: orderStates[row.st],
      created_at: at(row.at),
      credits,
      total,
      ...(row.credit === "—" ? {} : { credited: money(row.credit), paid_total: total }),
    };
  });
}

type BoardBatch = { id: string; acct: string; amt: string; src: string };
type BoardRefund = Record<"id" | "order" | "by" | "acct" | "amt" | "why" | "at" | "st", string> & { who?: string };
type BoardDispute = { acct: string; kind: string; at: string; st: string; detail: string };

// The board's numbers (b0931, o1048) as the contract's IDs: a UUID, or a TypeID of its own prefix, ending in the digits.
const boardUuid = (kind: number, id: string) => uuid(kind, Number(id.replace(/\D/g, "")));

// boardPaidBatches puts the board's top-ups (订单, 额度批次: 充值, each from an order) in place of the mocked batches,
// half an hour apart before the board's now. Its gifts and codes are not paid batches.
export function boardPaidBatches(state: AdminState, ad: BoardData) {
  state.paidBatches = (ad.batches as unknown as BoardBatch[])
    .filter((batch) => batch.src === "充值")
    .map((batch, i) => ({
      id: boardUuid(15, batch.id),
      account_id: boardAccount(batch.acct),
      amount: money(`¥${batch.amt}`),
      created_at: new Date(boardNow.getTime() - (i + 1) * 30 * 60_000).toISOString(),
      online: true,
    }));
}

const refundStates: Record<string, Partial<Schemas["PaymentRefund"]>> = {
  待审核: { state: "frozen" },
  已退款: { state: "succeeded" },
  已拒绝: { state: "failed" },
};

// boardRefunds puts the board's refunds (订单, 退款) in place of the mocked ones.
export function boardRefunds(state: AdminState, ad: BoardData) {
  const people = new Map(ad.users.map((user, i) => [user.n, userId(i + 1)]));
  state.refunds = (ad.refunds as unknown as BoardRefund[]).map((refund) => ({
    ...refundStates[refund.st],
    id: boardUuid(14, refund.id),
    order_id: orderId(refund.order),
    account_id: boardAccount(refund.acct),
    credits: money(refund.amt),
    amount: minorUnits(money(refund.amt)),
    requested_by: people.get(refund.by),
    approved_by: refund.st === "已退款" && refund.who ? people.get(refund.who) : undefined,
    via: "channel",
    reason: refund.why,
    created_at: at(refund.at),
  }));
}

const disputeStates: Record<string, Schemas["PaymentDiscrepancy"]["state"]> = { 待调查: "open", 已调查: "resolved" };

// The code the payments module records for each of the board's differences (internal/payments/credit.go): a payment the
// channel confirmed that credited nothing, and amounts that differ.
const disputeKinds: Record<string, string> = { d0077: "unmatched_payment", d0076: "amount_mismatch" };

// boardDiscrepancies puts the board's payment differences (订单, 支付差异) in place of the mocked one.
export function boardDiscrepancies(state: AdminState, ad: BoardData) {
  useDiscrepancies(
    state,
    (ad.disputes as unknown as (BoardDispute & { id: string; order: string })[]).map((row) => ({
      id: boardUuid(33, row.id),
      site_id: state.siteId,
      account_id: boardAccount(row.acct),
      order_id: orderId(row.order),
      kind: disputeKinds[row.id] ?? "amount_mismatch",
      state: disputeStates[row.st],
      created_at: at(row.at),
      detail: { note: row.detail },
    })),
  );
}

type BoardAlert = {
  id: string;
  sev: string;
  rule: string;
  val: string;
  obj: string;
  at: string;
  st: string;
  sent: [string, string, string][];
};

// The kind of each of the board's alerts whose sentence (dashboard todo.alerts) says what the board's title says, and
// the supplier it names. The board's reading (当时的值) and rule are not in an AlertEvent.
const alertKinds: Record<string, [kind: string, supplier?: string]> = {
  al92: ["endpoint_still_down"],
  al91: ["suppliers.low_balance", "Harbor"],
  al90: ["observability.spend_anomaly"],
  al89: ["payments.query_failed"],
  al88: ["endpoint_offline"],
};

// boardAlerts puts the board's alerts (运维监控, 告警) in place of the mocked ones.
export function boardAlerts(state: AdminState, ad: BoardData) {
  useAlertEvents(
    state,
    (ad.alerts as unknown as BoardAlert[]).map((alert) => {
      const [kind, supplier] = alertKinds[alert.id] ?? ["endpoint_offline"];
      const event: Schemas["AlertEvent"] = {
        id: boardUuid(40, alert.id),
        kind,
        key: alert.obj,
        severity: alert.sev === "bad" ? "critical" : "warning",
        state: alert.st === "已解决" ? "resolved" : "delivered",
        fired_at: at(alert.at),
        occurrences: 1,
        fields: { value: alert.val, ...(supplier ? { supplier } : {}) },
        receipts: alert.sent.map(([, sent], n) => ({
          id: uuid(41, Number(alert.id.replace(/\D/g, "")) * 10 + n),
          rule_id: alert.rule,
          sequence: n,
          state: sent === "已送达" ? "delivered" : "failed",
          at: at(alert.at),
        })),
      };
      return event;
    }),
  );
}

type BoardCodes = Record<"id" | "n" | "amt" | "exp" | "at" | "by" | "st", string> & { count: number; used: number };

// The API lists one row per code. Expand the quantities printed on the board without adding a batch field to the API.
export function boardCodes(state: AdminState, ad: BoardData) {
  const [base] = state.redeemCodes;
  if (!base) throw new Error("the mocked payments have no redemption code to copy");
  state.redeemCodes = (ad.redeem as unknown as BoardCodes[]).flatMap((batch) =>
    Array.from({ length: batch.count }, (_, i) => {
      const n = Number(batch.id.slice(2)) * 100 + i;
      const creator = ad.users.findIndex((person) => person.n === batch.by);
      return {
        id: `rdm_${pad(n)}` as Schemas["RedeemCodeId"],
        hint: pad(n, 4),
        note: batch.n,
        amount: money(batch.amt),
        expires_at: at(batch.exp),
        created_at: at(`2026-${batch.at}`),
        created_by: creator < 0 ? base.created_by : userId(creator + 1),
        state:
          i < batch.used ? ("used" as const) : batch.st === "已停用" ? ("disabled" as const) : ("enabled" as const),
      };
    }),
  );
}

type BoardAudit = { id: string; at: string; who: string; act: string; obj: string; why: string };

// The action the backend writes for each of the board's entries, by the board's words for it. The board's own words
// that the backend's do not say (提出售价变更) keep the nearest action.
const auditActions: Record<string, string> = {
  发放额度: "credit.add",
  解决告警: "alert_event.resolve",
  停用端点: "supplier.endpoint.enabled",
  提出售价变更: "approval.request",
  修改注册策略: "site_registration.update",
  批准退款: "refund.approve",
  拒绝提案: "approval.reject",
  修改平台默认预设: "routing.default.update",
  修改站点与品牌: "site_brand.update",
  修改请求限流: "rate_limit.update",
  修改登录方式: "site_sign_in.update",
  "修改运营 agent": "agent_limits.set",
};

// What a change is made to, by its action, as the API names it: a kind and an ID alongside its recorded name.
function auditTarget(state: AdminState, action: string, n: number) {
  const kind =
    action.startsWith("site") || action.startsWith("rate_limit") || action.startsWith("agent_limits")
      ? "site"
      : action === "credit.add"
        ? "account"
        : action.split(".")[0];
  const id = kind === "site" ? state.siteId : kind === "account" ? boardAccount("a3") : uuid(16, n + 1);
  return { target_kind: kind, target_id: id };
}

// boardAudit puts the board's log (操作日志) in place of the mocked entries: the board's people by their user IDs, the
// operations agent by its credential's.
export function boardAudit(state: AdminState, ad: BoardData) {
  const people = new Map(ad.users.map((user, i) => [user.n, userId(i + 1)]));
  state.audit = (ad.audit as unknown as BoardAudit[]).map((entry, n) => {
    const agent = entry.who.includes("agent");
    return {
      id: boardUuid(12, entry.id),
      actor_kind: agent ? "operations_agent" : "user",
      actor_id: agent ? `opc_${pad(1)}` : (people.get(entry.who) ?? userId(9)),
      action: auditActions[entry.act] ?? entry.act,
      module: "admin",
      target_name: entry.obj,
      ...auditTarget(state, auditActions[entry.act] ?? "", n),
      reason: entry.why || undefined,
      at: at(entry.at),
      site_id: state.siteId,
      detail: {},
    };
  });
  state.auditEntries = new Map(state.audit.map((entry) => [entry.id ?? "", entry]));
}

type BoardCall = { id: string; at: string; acct: string; model: string; dur: number; fee: string; st: string };

// What went wrong in the board's failed and limited calls, as the summary's error kind; a call that succeeded on another
// line has none.
const callErrors: Record<string, string | undefined> = { fail: "upstream_error", limit: "rate_limited" };

// boardCalls puts the board's calls (使用记录) in place of the mocked ones.
export function boardCalls(state: AdminState, ad: BoardData) {
  state.calls = (ad.calls as unknown as BoardCall[]).map((call) => ({
    id: call.id,
    at: at(call.at),
    account_id: boardAccount(call.acct),
    site_id: state.siteId,
    model: call.model,
    latency_ms: Math.round(call.dur * 1000),
    price: money(call.fee),
    ...(callErrors[call.st] ? { error_kind: callErrors[call.st] } : {}),
  }));
}

type BoardSupplier = { id: string; name: string; st: string; days: number | null };
type BoardLine = { id: string; sup: string; group: string; on: boolean; ttft: number | null };
type BoardKey = { sup: string; line: string; conc: number };
type BoardOps = {
  req: number[];
  err: number[];
  p50: number[];
  p95: number[];
  tpm: number;
  sw: number;
  ttft: number[];
  dur: number[];
  hist: [string, number][];
  why: [string, number, number][];
  by: Record<string, [number, number]>;
};

const supplierStates: Record<string, Schemas["SupplierStatus"]> = {
  active: "active",
  paused: "paused",
  setup: "connecting",
};

// boardSuppliers puts the board's upstream accounts in place of the mocked ones: each with its lines as groups taken in,
// its balance in days and its keys. The supplier whose key is at its ceiling (Harbor's) comes first, as the mock holds
// the first key of the list at its ceiling (admin-monitor-api.ts listCredentials).
function boardSuppliers(state: AdminState, ad: BoardData) {
  const [base] = state.suppliers;
  if (!base) throw new Error("the mocked suppliers are missing");
  const lines = ad.lines as unknown as BoardLine[];
  const keys = ad.upk as unknown as BoardKey[];
  const sup = (ad.sup as unknown as BoardSupplier[]).toSorted(
    (a, b) => Number(b.id === "harbor") - Number(a.id === "harbor"),
  );
  state.suppliers = sup.map((one, i) => {
    const groups = lines
      .filter((line) => line.sup === one.id)
      .map((line, n) => ({
        id: uuid(3, (i + 1) * 100 + n + 1),
        upstream_ref: line.group,
        name: line.group,
        ratio: "1",
        selected: true,
        present: true,
        codename: line.id,
      }));
    const group = (line: string) => groups.find((one) => one.codename === line)?.id ?? "";
    return {
      ...base,
      supplier: {
        ...base.supplier,
        id: uuid(2, i + 1),
        name: one.name,
        status: supplierStates[one.st] ?? "active",
        balance_days: one.days ?? undefined,
      },
      groups,
      credentials: keys
        .filter((key) => key.sup === one.id)
        .map((key, n) => ({
          id: uuid(4, (i + 1) * 100 + n + 1),
          group_id: group(key.line),
          upstream_key_ref: `key-${one.id}-${n + 1}`,
          status: "active" as const,
          max_concurrency: key.conc,
        })),
      unbound_keys: [],
      endpoints: [],
    };
  });
}

// The board's failure causes as the call log's error kinds, and whether each is the supplier's side.
const causeKinds: Record<string, string> = {
  "上游返回 5xx": "upstream_error",
  上游超时: "timeout",
  上游限流: "upstream_rate_limited",
  请求格式不对: "invalid_request",
  余额不足: "insufficient_balance",
};

// The board's lines by their traffic in the hour (AD.ops[0].by), on the groups boardSuppliers made of them.
function monitorLines(state: AdminState, ad: BoardData, ops: BoardOps) {
  const lines = ad.lines as unknown as BoardLine[];
  const groupOf = (id: string) =>
    state.suppliers.flatMap((detail) =>
      detail.groups
        .filter((group) => group.codename === id)
        .map((group) => ({ supplier: detail.supplier.id, group: group.id })),
    )[0];
  return Object.entries(ops.by).flatMap(([id, [count, failures]]) => {
    const where = groupOf(id);
    const ttft = lines.find((line) => line.id === id)?.ttft;
    return where
      ? [
          {
            supplier_id: where.supplier,
            group_id: where.group,
            calls: count,
            failures,
            ...(ttft == null ? {} : { first_token_ms_p50: Math.round(ttft * 1000) }),
          },
        ]
      : [];
  });
}

// boardMonitor puts the board's last hour (运维监控, 概况: AD.ops[0]) in place of the mocked summary, on the board's
// suppliers, lines and alerts, so the health score is worked out from the same things the board's is.
export function boardMonitor(state: AdminState, ad: BoardData) {
  boardAlerts(state, ad);
  boardSuppliers(state, ad);
  const ops = (ad.ops as unknown as BoardOps[])[0];
  if (!ops) throw new Error("the board has no last hour");
  const start = new Date("2026-11-23T13:00:00+08:00").getTime();
  const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
  const calls = sum(ops.req);
  const ms = (seconds: number[]) => ({
    p50: Math.round((seconds[0] ?? 0) * 1000),
    p90: Math.round((seconds[1] ?? 0) * 1000),
    p95: Math.round((seconds[2] ?? 0) * 1000),
    p99: Math.round((seconds[3] ?? 0) * 1000),
  });
  const bounds = [1000, 2000, 5000, 10000, 30000];
  useMonitor(state, {
    window: "1h",
    since: new Date(start).toISOString(),
    until: new Date(start + 60 * 60_000).toISOString(),
    bucket_seconds: 60,
    buckets: ops.req.map((count, i) => ({
      at: new Date(start + i * 60_000).toISOString(),
      calls: count,
      failures: ops.err[i] ?? 0,
      tokens: Math.round(ops.tpm * 10_000),
      first_token_ms_p50: Math.round((ops.p50[i] ?? 0) * 1000),
      first_token_ms_p95: Math.round((ops.p95[i] ?? 0) * 1000),
    })),
    calls,
    failures: sum(ops.err),
    tokens: Math.round(ops.tpm * 10_000) * ops.req.length,
    switched_calls: Math.round((calls * ops.sw) / 100),
    first_token_ms: ms(ops.ttft),
    total_ms: ms(ops.dur),
    durations: ops.hist.map(([, share], i) => ({
      ...(bounds[i] === undefined ? {} : { below_ms: bounds[i] }),
      calls: Math.round(share * 10),
    })),
    failure_causes: ops.why.map(([label, count, upstream]) => ({
      error_kind: causeKinds[label] ?? label,
      upstream: upstream === 1,
      calls: count,
    })),
    lines: monitorLines(state, ad, ops),
  });
}

type BoardProposal = {
  id: string;
  kind: string;
  title: string;
  why?: string;
  amount?: number;
  at: string;
  exp: string;
  st: string;
};

// The board's compensations increase the wallet (its balance diff); they are credit grants, not payment refunds.
// The operations API does not expose a proposed routing preset or a proposed endpoint toggle.
export function boardApprovals(state: AdminState, ad: BoardData) {
  boardAgent(state, ad);
  const approvals = approvalsOf(state);
  const accounts = ad.accts as unknown as { id: string; n: string }[];
  const caps = (ad.caps as unknown as { cat: string; single: string; day: string; usedDay: string }[]).find(
    (row) => row.cat === "额度发放",
  );
  if (!caps) throw new Error("the board has no credit grant policy");
  const proposals = (ad.approvals as unknown as BoardProposal[]).flatMap<Schemas["OperationsApproval"]>((proposal) => {
    const n = Number(proposal.id.slice(2));
    const base = approvals.find((one) => one.tool === (proposal.kind === "定价" ? "price_publish" : "credit_grant"));
    if (!base || !["额度", "定价"].includes(proposal.kind)) return [];
    const row = {
      ...base,
      id: uuid(17, n),
      operation_id: uuid(18, n),
      agent_reason: proposal.why ?? "",
      requested_at: at(proposal.at),
      expires_at: at(proposal.exp),
      decidable: proposal.st === "待审批" && Date.parse(at(proposal.exp)) > boardNow.getTime(),
    };
    if (proposal.kind === "定价") {
      const model = proposal.title.split(" ")[1];
      return [{ ...row, summary: { name: model, currency: "CNY" } }];
    }
    const owner = ad.users.find((user) => proposal.title.includes(user.n));
    const account = accounts.find((one) => one.id === owner?.acct || proposal.title.includes(one.n));
    const face = proposal.amount ?? Number(proposal.title.match(/[\d,]+(?= 额度)/)?.[0]?.replaceAll(",", ""));
    if (!account || !Number.isFinite(face)) return [];
    const amount = money(String(face));
    const cap = {
      ...amount,
      single_max: money(caps.single).amount,
      daily_max: money(caps.day).amount,
      daily_used: money(caps.usedDay).amount,
    };
    return [
      {
        ...row,
        target: { kind: "account", id: boardAccount(account.id) },
        state: proposal.st === "已拒绝" ? ("rejected" as const) : ("pending" as const),
        operation_state: proposal.st === "已拒绝" ? ("rejected" as const) : ("pending_approval" as const),
        params: amount,
        summary: { account: account.n, account_id: boardAccount(account.id), ...amount, cap },
      },
    ];
  });
  approvals.splice(0, approvals.length, ...proposals);
}
