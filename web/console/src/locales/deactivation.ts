// The messages of the settings page's 注销账号 card and its dialog. Both languages stay together, as in settings.ts.
import type { Messages } from "@axiom/ui";

export const zh = {
  title: "注销账号",
  body: "注销后不能再登录，也不能恢复。所有 Key 会停用，账户里剩下的钱作废、不退还。",
  action: "注销",
  dialogTitle: "注销账号",
  loading: "正在读取账户里还剩多少钱…",
  warning: "注销后，下面这些钱全部作废，不予退还，也不能转给别人：",
  balance: "余额",
  plan: "套餐剩余额度",
  debt: "你的余额是负数（欠费 {{amount}}），注销后仍记在账上。",
  irreversible:
    "注销立即生效：所有登录会退出，所有 API Key 和管理 Key 会停用，自带的供应商 Key 会删除。这个邮箱不能再注册。",
  blocked: "现在还不能注销：",
  blockers: {
    owns_site: "你的账户还开着站点，先停用站点。",
    team: "你还在团队里，团队的所有者转让以后才支持。",
    pending_orders: "有充值订单在等你付款，先取消它或等它过期。",
    in_flight: "有调用正在扣费或有退款正在处理，稍后再试。",
  },
  confirmEmail: "输入你的邮箱 {{email}} 确认",
  password: "当前密码",
  code: "验证器里的 6 位数或一个恢复码",
  emailMismatch: "邮箱和当前账号不一致。",
  passwordRequired: "请输入当前密码。",
  codeRequired: "请输入验证码。",
  changed: "账户里的钱刚刚有变动，下面是最新的金额，请再确认一次。",
  submit: "注销并放弃这些钱",
  cancel: "取消",
};

export const en: Messages<typeof zh> = {
  title: "Deactivate account",
  body: "You can no longer sign in, and it cannot be undone. Every key stops working, and the money left in the account is forfeited, not refunded.",
  action: "Deactivate",
  dialogTitle: "Deactivate account",
  loading: "Reading what is left in the account…",
  warning: "When you deactivate, all of this is forfeited. It is not refunded and cannot be moved to anyone else:",
  balance: "Balance",
  plan: "Plan credit left",
  debt: "Your balance is negative (you owe {{amount}}); it stays owed after deactivation.",
  irreversible:
    "Deactivation takes effect at once: every sign-in ends, every API and management key stops working, and your own provider keys are deleted. This email cannot be registered again.",
  blocked: "You can’t deactivate yet:",
  blockers: {
    owns_site: "Your account still runs a site. Disable the site first.",
    team: "You belong to a team. Handing over a team comes later.",
    pending_orders: "A top-up is waiting for payment. Cancel it or let it expire first.",
    in_flight: "A call is still being charged or a refund is being processed. Try again shortly.",
  },
  confirmEmail: "Type your email {{email}} to confirm",
  password: "Current password",
  code: "The 6-digit code from your authenticator, or a recovery code",
  emailMismatch: "That isn’t this account’s email.",
  passwordRequired: "Enter your current password.",
  codeRequired: "Enter the code.",
  changed: "The money in the account just changed. These are the latest amounts; confirm again.",
  submit: "Deactivate and forfeit this money",
  cancel: "Cancel",
};
