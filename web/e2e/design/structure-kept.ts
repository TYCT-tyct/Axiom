// Differences the admin keeps on purpose, each with its basis (docs/frontend.md「截图对比」). Every entry must match a
// difference of its view in a run, or design-structure.spec.ts fails on it: no entry outlives its difference.
export type Kept = {
  // The view as design-structure.spec.ts names it: the board's route, a colon and the tab ("pricing:policy").
  view: string;
  // The difference as diffOutlines words it ("缺少列「对象」").
  item: string;
  kind: "kept" | "doc" | "api-missing" | "board-error";
  basis: string;
};

export const kept: Kept[] = [];
