import type { ReactNode } from "react";
import { classes } from "../classes";
import s from "./status-dot.module.css";

export type StatusTone = "ok" | "warn" | "bad" | "neutral";

// How a success rate (0 to 1) reads wherever one is shown (the design's 成功率): under 99% is to watch, under 97% has
// gone wrong. The rate is compared in millionths, so a quotient a hair under 0.97 (1 - 0.03) is not taken for under it.
export function successTone(rate: number): Exclude<StatusTone, "neutral"> {
  const millionths = Math.round(rate * 1_000_000);
  return millionths < 970_000 ? "bad" : millionths < 990_000 ? "warn" : "ok";
}

// StatusDot is a state as the design draws every state (状态和标签): a dot in one of its three colours, green as
// working, yellow as to watch, red as gone wrong, or grey as stopped, and the words or the number beside it, never on
// a tint. It is also the figure of a rate in a column (the admin's .qsd), where a tag's box would not line up. The
// words or the number carry the meaning; the dot only adds the colour, so it is hidden from a screen reader.
// tinted also colours the words by the tone (the admin's .adst in a table): to watch and gone wrong in their text
// colours, stopped muted, working in the text's own colour even on a dimmed row.
export function StatusDot({
  tone = "ok",
  tinted = false,
  small = false,
  children,
}: {
  tone?: StatusTone;
  tinted?: boolean;
  // In a settings row's controls, the state beside a button is in the row's small type (.qsd.adst).
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={classes(s.root, small && s.small, tinted && s[`${tone}Text`])}>
      <i className={classes(s.dot, s[tone])} aria-hidden="true" />
      {children}
    </span>
  );
}
