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

export const kept: Kept[] = [
  unreached(
    "supplier:harbor:req",
    "The admin's supplier page has no request-settings tab (admin/src/pages/supplier.tsx: groups, models, keys, sync, settings).",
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
  unreached(
    "s-theme:home",
    "The admin has no theme page: its navigation and settings routes name none (admin/src/nav/settings.ts).",
  ),
  unreached(
    "s-theme:app",
    "The admin has no theme page: its navigation and settings routes name none (admin/src/nav/settings.ts).",
  ),
  unreached(
    "s-theme:open",
    "The admin has no theme page: its navigation and settings routes name none (admin/src/nav/settings.ts).",
  ),
  unreached(
    "rmodel",
    "docs/frontend.md「后台路由」: a model's lines open inline in its row of the by-model tab (admin/src/suppliers/by-model-tab.tsx, expanded); only a line has a drawer, so no page or drawer shows one model.",
  ),
];
