import type { Page } from "@playwright/test";
import { useAccountCounts } from "./admin-accounts-api.ts";
import type { AdminState } from "./admin-data.ts";
import { pad, type Schemas, siteId, tierId } from "./admin-fixtures.ts";
import { loading } from "./design/stage.ts";

// The AxAdmin board's own demo data (its script's AD), read from the open board, and one adapter per API shape that turns
// the board's rows into the mocked API's, so a design scene's tables, cards and settings rows hold what the board draws
// and compare whole (design-admin.ts). Only design scenes use these: the other specs keep their own fixtures.

type Row = Record<string, unknown>;
export type BoardData = { users: BoardUser[] } & Record<string, Row[] | Row>;
type BoardUser = {
  n: string;
  e: string;
  acct: string;
  bal: string;
  spend: string;
  seen: string;
  off: boolean;
  grants: string[];
};

// The board's "now": its story is told at 13:58 on 23 November (AD's `now`), Beijing time.
export const boardNow = new Date("2026-11-23T13:58:00+08:00");

// AD is a const of the board's script: a binding of the global scope, not a property of window, so it is read by name.
export const boardData = (board: Page) => board.evaluate<BoardData>("AD");

// money turns the board's "¥1,284.60" or "$3.20" into the contract's nano-units: nine decimals, no float.
export function money(text: string): Schemas["Money"] {
  const currency = text.includes("$") ? "USD" : "CNY";
  const [whole = "0", fraction = ""] = text.replaceAll(/[^\d.]/g, "").split(".");
  const amount = `${whole}${fraction.padEnd(9, "0")}`.replace(/^0+(?=\d)/, "");
  return { amount: text.includes("−") || text.startsWith("-") ? `-${amount}` : amount, currency };
}

// at turns the board's relative and short times (刚刚, 8 分钟前, 今天 10:02, 昨天, 11-22 21:33, 13:58:41, 2026-12-15) into
// an instant around boardNow, so the page writes them as the board does.
// A page draws its list while its clock still runs towards the scene's moment, up to `loading` before it (stage.ts), so a
// relative time is counted back from that start: 8 分钟前 stays 8 minutes, and 刚刚 is not ahead of the page's clock.
export function at(text: string): string {
  const minutes = (n: number) => new Date(boardNow.getTime() - loading - n * 60_000).toISOString();
  const day = (date: string, time = "12:00") => new Date(`${date}T${time}+08:00`).toISOString();
  const ago = text.match(/^(\d+) (分钟|小时|天)前$/);
  if (ago) return minutes(Number(ago[1]) * { 分钟: 1, 小时: 60, 天: 1440 }[ago[2] as "分钟"]);
  if (text === "刚刚") return minutes(0);
  if (text === "昨天") return day("2026-11-22");
  const today = text.match(/^(?:今天 )?(\d\d:\d\d(?::\d\d)?)$/);
  if (today) return day("2026-11-23", today[1]);
  const short = text.match(/^(\d\d-\d\d) (\d\d:\d\d)$/);
  if (short) return day(`2026-${short[1]}`, short[2]);
  if (/^\d{4}-\d\d-\d\d$/.test(text)) return day(text, "00:00");
  throw new Error(`the board's time "${text}" has no instant here`);
}

// The board names roles in Chinese; the API by their names.
const roleNames: Record<string, string> = { 管理员: "admin", 客服: "support", 只读审计: "viewer" };

// The board's accounts are a2…a7; the mocked API's IDs are its own form.
export const boardAccount = (id: string) => `acct_${pad(Number(id.slice(1)))}` as Schemas["AccountId"];

// boardUsers puts the board's people (用户管理, 用户) in place of the mocked users, keeping each mocked user's ID, tier and
// account fields the board does not draw.
export function boardUsers(state: AdminState, ad: BoardData) {
  state.users = ad.users.map((user, i) => {
    const base = state.users[i] ?? state.users[0];
    return {
      ...(base as Schemas["UserSummary"]),
      account_id: boardAccount(user.acct),
      site_id: siteId,
      email: user.e,
      display_name: user.n,
      status: "active",
      sign_in_disabled: user.off,
      balance: money(user.bal),
      spent_this_month: money(user.spend),
      last_active_at: at(user.seen),
      platform_roles: user.grants.map((grant) => roleNames[grant] ?? grant),
    };
  });
}

type BoardAccount = {
  id: string;
  n: string;
  kind: string;
  tier: string;
  bal: number;
  spend: string;
  keys: number;
  members: number;
  st: string;
};

// boardAccounts puts the board's accounts (用户管理, 账户) and its tiers in place of the mocked ones.
export function boardAccounts(state: AdminState, ad: BoardData) {
  state.tiers = (ad.tiers as unknown as string[]).map((name, i) => ({ id: tierId(i + 1), name }));
  const tier = (name: string) => state.tiers.find((ref) => ref.name === name) ?? (state.tiers[0] as Schemas["TierRef"]);
  const base = [...state.accounts.values()][0] as Schemas["AccountDetail"];
  const accounts = ad.accts as unknown as BoardAccount[];
  state.accounts = new Map(
    accounts.map((account) => {
      const id = boardAccount(account.id);
      const off = account.st === "off";
      const detail: Schemas["AccountDetail"] = {
        ...base,
        id,
        name: account.n,
        kind: account.kind === "团队" ? "organization" : "personal",
        status: off ? "disabled" : "active",
        calls_suspended: off,
        tier: tier(account.tier),
        balance: { ...base.balance, balance: money(`¥${account.bal}`), spent_this_month: money(account.spend) },
      };
      return [id, detail];
    }),
  );
  useAccountCounts(state, new Map(accounts.map((a) => [boardAccount(a.id), { keys: a.keys, members: a.members }])));
}
