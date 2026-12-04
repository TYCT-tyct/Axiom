import { type ReactNode, useId } from "react";
import { classes } from "../classes";
import s from "./preset-group.module.css";

// A group of settings set by a level first (the admin's .adpwrap, .adpv, .adpmore and .adprows in admin_style2.css): the
// levels (a segmented control) with a sentence under them, then the group's rows folded under a line that says how many
// there are and how many are changed. ruled sets the group apart by a line from rows of the card above it; dimmed shows
// the levels faded and not to be pressed, for a group that does not apply now. The fold opens and closes by `open`,
// which the page holds, as it may open it itself (a row the palette leads to).
export function PresetGroup({
  levels,
  sentence,
  fold,
  ruled = false,
  dimmed = false,
  children,
}: {
  levels: ReactNode;
  sentence?: ReactNode;
  fold: { label: string; summary: string; changed: boolean; action: string; open: boolean; onToggle: () => void };
  ruled?: boolean;
  dimmed?: boolean;
  children: ReactNode;
}) {
  const rows = useId();
  return (
    <div className={classes(s.group, ruled && s.ruled)}>
      <div className={classes(s.head, dimmed && s.dim)} inert={dimmed}>
        {levels}
        {sentence ? <p className={s.sentence}>{sentence}</p> : null}
      </div>
      <button type="button" className={s.more} aria-expanded={fold.open} aria-controls={rows} onClick={fold.onToggle}>
        <span>{fold.label}</span>
        <em className={fold.changed ? s.changed : undefined}>{fold.summary}</em>
        <b>{fold.action}</b>
      </button>
      <div className={classes(s.rows, fold.open && s.open)}>
        <div id={rows} inert={!fold.open}>
          {children}
        </div>
      </div>
    </div>
  );
}

// What a row of the group says under itself when it is not at the group's recommended value: what that is, and a button
// that puts it in the row.
export function PresetRecommended({ text, action, onUse }: { text: string; action: string; onUse: () => void }) {
  return (
    <span className={s.recommended}>
      {text}
      <button type="button" onClick={onUse}>
        {action}
      </button>
    </span>
  );
}
