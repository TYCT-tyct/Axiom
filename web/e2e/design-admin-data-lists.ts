import type { AdminState } from "./admin-data.ts";
import { useDiscrepancies } from "./admin-finance-api.ts";
import { pad, type Schemas, uuid } from "./admin-fixtures.ts";
import { subscriptionsOf } from "./admin-subscriptions-api.ts";
import { at, type BoardData, boardAccount, boardNow, boardUsers, money } from "./design-admin-data.ts";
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

type BoardBatch = { id: string; acct: string; amt: string; src: string };
type BoardRefund = { acct: string; amt: string; why: string; at: string; st: string };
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
  const [base] = state.refunds;
  if (!base) throw new Error("the mocked payments have no refund to copy");
  state.refunds = (ad.refunds as unknown as (BoardRefund & { id: string })[]).map((refund) => ({
    ...base,
    ...refundStates[refund.st],
    id: boardUuid(14, refund.id),
    account_id: boardAccount(refund.acct),
    credits: money(refund.amt),
    reason: refund.why,
    created_at: at(refund.at),
  }));
}

const disputeStates: Record<string, Schemas["PaymentDiscrepancy"]["state"]> = { 待调查: "open", 已调查: "resolved" };

// boardDiscrepancies puts the board's payment differences (订单, 支付差异) in place of the mocked one.
export function boardDiscrepancies(state: AdminState, ad: BoardData) {
  useDiscrepancies(
    state,
    (ad.disputes as unknown as (BoardDispute & { id: string; order: string })[]).map((row) => ({
      id: boardUuid(33, row.id),
      site_id: state.siteId,
      account_id: boardAccount(row.acct),
      order_id: `ord_${pad(Number(row.order.replace(/\D/g, "")))}` as Schemas["OrderId"],
      kind: row.kind,
      state: disputeStates[row.st],
      created_at: at(row.at),
      detail: { note: row.detail },
    })),
  );
}
