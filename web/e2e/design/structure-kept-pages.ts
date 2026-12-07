import { excuse, type Kept } from "./structure-allow.ts";

const missing = (kind: string, ...labels: string[]) => labels.map((label) => `缺少${kind}「${label}」`);
const extra = (kind: string, ...labels: string[]) => labels.map((label) => `多出${kind}「${label}」`);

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
  ...excuse(
    "s-site",
    "kept",
    "settings-site.tsx offers all four billing preferences in a native select (ChoiceSetting). Its closed options do not appear in the visible outline.",
    ...missing("选项", "先用套餐额度", "只用余额"),
  ),
  ...excuse(
    "s-site",
    "kept",
    "site-logo.tsx distinguishes uploading the first logo from replacing an existing logo.",
    "缺少按钮「更换」",
    "多出按钮「设置 logo」",
  ),
  ...excuse("s-site", "kept", "site-brand.tsx previews both themes before save.", "多出字段「浅色与深色预览」"),
  ...excuse(
    "s-session",
    "doc",
    "docs/frontend.md「后台系统」 keeps individual settings under 逐项调整. admin-scenes.ts opens both controls in the session scene, exposing the editable values and their units.",
    ...extra(
      "字段",
      "控制台多久不操作就退出",
      "天",
      "控制台最长保持登录",
      "管理后台多久不操作就退出",
      "分钟",
      "管理后台最长保持登录",
      "小时",
      "同一个 IP 短时间内最多尝试登录",
      "次",
      "同一个 IP 每分钟最多尝试登录",
      "同一个邮箱连续输错密码",
      "同一个用户连续输错验证码",
      "一次验证最多试几次",
    ),
  ),
  ...excuse(
    "s-signin",
    "board-error",
    "OAuthProvider in api/admin.yaml enumerates LinuxDO, GitHub and Google. WeChat cannot be configured.",
    "缺少字段「微信」",
    "多出字段「LinuxDO」",
  ),
  ...excuse(
    "s-limits",
    "doc",
    "docs/frontend.md「后台系统」 excludes a recommended preset when the account limits response has no defaults.",
    "缺少选项「推荐」",
  ),
  ...excuse(
    "s-limits",
    "doc",
    "docs/frontend.md「后台系统」 puts the site-currency spending limit outside the account preset, with an index for multiple cards.",
    ...extra("小节标题", "Key", "这一页"),
    ...extra("字段", "新 Key 的每日花费上限", "USD"),
  ),
];
