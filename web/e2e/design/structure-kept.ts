// What the structure comparison leaves out or excuses, each with its basis (docs/frontend.md「截图对比」). A "not-compared"
// entry takes a whole view of the board out of the comparison (its item is empty); every other kind excuses one difference
// of its view. Every entry must match something in a run, or design-structure.spec.ts fails on it: no entry outlives its
// difference, and a view that is neither compared nor listed here fails too.
export type Kept = {
  // The view as design-structure.spec.ts names it: the board's route, a colon and the tab ("pricing:policy").
  view: string;
  // The difference as diffOutlines words it ("缺少列「对象」"); empty for not-compared.
  item: string;
  kind: "kept" | "doc" | "api-missing" | "board-error" | "not-compared";
  basis: string;
};

const unreached = (view: string, basis: string): Kept => ({ view, item: "", kind: "not-compared", basis });

const excuse = (view: string, kind: Kept["kind"], basis: string, ...items: string[]): Kept[] =>
  items.map((item) => ({ view, item, kind, basis }));

export const kept: Kept[] = [
  unreached(
    "supplier:harbor:req",
    "New in the board's 12-05 round (an upstream account's request settings, after New API's channel form): the backend has none of these settings yet, a new feature outside #1012, tracked in #1015.",
  ),
  unreached(
    "routing0",
    "A page of the board that no navigation entry, link or alias reaches (adNavDef, adAlias); the routing page is `routing`.",
  ),
  unreached(
    "alerts",
    "The board's alias of the monitor's alerts tab (adAlias: alerts → ops:alerts), compared as ops:alerts.",
  ),
  unreached(
    "upkeys",
    "The board's alias of the suppliers' keys tab (adAlias: upkeys → suppliers:keys), compared as suppliers:keys.",
  ),
  unreached("s-theme:home", "docs/frontend.md「后台系统」: 主题不做 (the admin's settings have no theme page)."),
  unreached("s-theme:app", "docs/frontend.md「后台系统」: 主题不做 (the admin's settings have no theme page)."),
  unreached("s-theme:open", "docs/frontend.md「后台系统」: 主题不做 (the admin's settings have no theme page)."),
  unreached(
    "rmodel",
    "docs/frontend.md「后台路由」: a model's lines open inline in its row of the by-model tab (admin/src/suppliers/by-model-tab.tsx, expanded); only a line has a drawer, so no page or drawer shows one model.",
  ),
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
