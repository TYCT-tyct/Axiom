// What an allowance is, and the helper that writes one: shared by structure-kept.ts and the group files it gathers.
export type Kept = {
  // The view as design-structure.spec.ts names it: the board's route, a colon and the tab ("pricing:policy").
  view: string;
  // The difference as diffOutlines words it ("缺少列「对象」"); empty for not-compared.
  item: string;
  kind: "kept" | "doc" | "api-missing" | "board-error" | "not-compared";
  basis: string;
};

export const excuse = (view: string, kind: Kept["kind"], basis: string, ...items: string[]): Kept[] =>
  items.map((item) => ({ view, item, kind, basis }));
