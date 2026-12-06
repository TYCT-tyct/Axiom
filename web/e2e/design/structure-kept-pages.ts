import { excuse, type Kept } from "./structure-allow.ts";

// The structure comparison's allowances for the admin's settings, users, money, subscriptions, records, approvals,
// announcements, monitoring and sign-in pages; the shape and the rules are in structure-kept.ts.
export const keptPages: Kept[] = [
  ...excuse(
    "audit",
    "api-missing",
    "AuditEntry has no change summary: its detail is free-form, to be shown as labelled values and decided nothing from (api/admin.yaml AuditEntry.detail); the drawer shows it whole.",
    "缺少列「变更」",
  ),
  // The audit, calls and other lists load by cursor and append (docs/frontend.md「后台外壳」, 「决策与理由」 calls row).
  ...excuse(
    "audit",
    "kept",
    "Lists load the next page by cursor and append (docs/frontend.md「后台外壳」).",
    "多出按钮「加载更多」",
  ),
  ...excuse(
    "s-reg",
    "kept",
    "Registration codes (docs/domains/accounts.md「管理员注册码」) and the optional email code (accounts.md「邮箱验证码」) are built product features the board does not draw.",
    "多出列「注册码」",
    "多出列「状态」",
    "多出列「操作」",
    "多出按钮「创建注册码」",
    "多出按钮「作废」",
    "多出小节标题「注册码」",
    "多出小节标题「邮箱验证」",
    "多出字段「邮箱验证码」",
  ),
];
