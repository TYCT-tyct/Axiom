import type { AdminState } from "./admin-data.ts";
import type { Ctx } from "./admin-route.ts";
import { fail, paged } from "./mock.ts";

// How many keys and members an account has, where a scene names them (the board's demo); otherwise 2 keys, and 3 members
// of a team.
const counts = new WeakMap<AdminState, Map<string, { keys: number; members: number }>>();
export const useAccountCounts = (state: AdminState, of: Map<string, { keys: number; members: number }>) =>
  counts.set(state, of);

// The accounts the way the list reads them: the money and how many keys and members each has, the owner's email as well
// as the name to search by.
export function listAccounts({ query, state }: Ctx<"/api/admin/v1/accounts", "get">) {
  const search = (query.get("search") ?? "").toLowerCase();
  const kind = query.get("kind");
  const accounts = [...state.accounts.values()]
    .filter(
      (account) =>
        (!kind || account.kind === kind) &&
        [account.name, account.owner.email].some((text) => text.toLowerCase().startsWith(search)),
    )
    .map((account) => ({
      id: account.id,
      site_id: account.site_id,
      name: account.name,
      kind: account.kind,
      calls_suspended: Boolean(account.calls_suspended),
      tier: account.tier,
      balance: account.balance.balance,
      spent_this_month: account.balance.spent_this_month,
      key_count: counts.get(state)?.get(account.id)?.keys ?? 2,
      member_count: counts.get(state)?.get(account.id)?.members ?? (account.kind === "organization" ? 3 : 1),
      created_at: account.created_at,
    }));
  const page = paged(accounts, query);
  return page ? ({ status: 200, json: page } as const) : fail(400, "invalid_request");
}
