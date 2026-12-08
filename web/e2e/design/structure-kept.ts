import type { Kept } from "./structure-allow.ts";
import { keptPages } from "./structure-kept-pages.ts";
import { keptSupply } from "./structure-kept-supply.ts";

// What the structure comparison leaves out or excuses, each with its basis (docs/frontend.md「截图对比」). A "not-compared"
// entry takes a whole view of the board out of the comparison (its item is empty); every other kind excuses one difference
// of its view. Every entry must match something in a run, or design-structure.spec.ts fails on it: no entry outlives its
// difference, and a view that is neither compared nor listed here fails too.
const unreached = (view: string, basis: string): Kept => ({ view, item: "", kind: "not-compared", basis });

export type { Kept };

// Each group of pages keeps its own list (structure-kept-*.ts), so the units working on them do not edit one file.
export const kept: Kept[] = [
  ...keptSupply,
  ...keptPages,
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
];
