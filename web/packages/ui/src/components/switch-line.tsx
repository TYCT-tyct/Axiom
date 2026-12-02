import type { ReactNode } from "react";
import s from "./switch-line.module.css";

// SwitchLine is the line that switches between signing in and registering: it reads at the body's size with its link
// in the accent colour, where the board's other notes stay small and grey (#1006, decision 7).
export function SwitchLine({ children }: { children: ReactNode }) {
  return <span className={s.line}>{children}</span>;
}
