import type { ReactNode } from "react";
import s from "./button-row.module.css";

// ButtonRow lays a few buttons, or a switch and its words, in one wrapping row.
export function ButtonRow({ children }: { children: ReactNode }) {
  return <div className={s.root}>{children}</div>;
}
