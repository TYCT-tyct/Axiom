import type { AdminState } from "./admin-data.ts";
import { type Schemas, uuid } from "./admin-fixtures.ts";
import { approvalsOf } from "./admin-operations.ts";
import { at, type BoardData, boardAccount, boardNow, money } from "./design-admin-data.ts";
import { boardAgent } from "./design-admin-data-settings.ts";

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

type BoardCap = {
  cat: string;
  single: string;
  day: string;
  usedDay: string;
  week: string;
  obj: string;
  count: number;
  hard: string;
};

// capDetail in internal/operations/caps.go includes every window even when nothing has been spent.
function capSnapshot(caps: BoardCap, amount: Schemas["Money"]) {
  return {
    ...amount,
    single_max: money(caps.single).amount,
    daily_max: money(caps.day).amount,
    daily_used: money(caps.usedDay).amount,
    policy_rev: 1,
    hard_single_max: money(caps.hard).amount,
    hard_daily_max: money(caps.hard).amount,
    hard_weekly_max: money(caps.week).amount,
    weekly_max: money(caps.week).amount,
    weekly_used: money(caps.usedDay).amount,
    object_daily_used: "0",
    object_daily_max: money(caps.obj).amount,
    daily_count: 0,
    daily_count_max: caps.count,
    paused: false,
  };
}

// The board's compensations increase the wallet (its balance diff); they are credit grants, not payment refunds.
// The operations API does not expose a proposed routing preset or a proposed endpoint toggle.
export function boardApprovals(state: AdminState, ad: BoardData) {
  boardAgent(state, ad);
  const approvals = approvalsOf(state);
  const accounts = ad.accts as unknown as { id: string; n: string }[];
  const caps = (ad.caps as unknown as BoardCap[]).find((row) => row.cat === "额度发放");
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
    const cap = capSnapshot(caps, amount);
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
