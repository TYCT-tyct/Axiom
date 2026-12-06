import { DataTable as Rows, TableDesign } from "@axiom/ui";
import type { ComponentProps, ReactNode } from "react";

// The admin and console share row selection, sorting, expandable sections and placeholders.
const design = {
  table: "adt",
  hover: "hov",
  phoneHidden: "phx",
  desktopOnly: "adtx",
  sortHead: "adsth",
  sort: "adsort",
  sorted: "on",
  hint: "adhtip",
  current: "on",
  picked: "adsel",
  dim: "addim",
  check: "adckc",
  section: "adzh",
};

export function DataTable<T>(props: ComponentProps<typeof Rows<T>>) {
  return (
    <TableDesign.Provider value={design}>
      <Rows {...props} />
    </TableDesign.Provider>
  );
}

export function CellTitle({ children }: { children: ReactNode }) {
  return <b className="adb">{children}</b>;
}
