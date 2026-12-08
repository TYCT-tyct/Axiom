import { type ReactNode, useId } from "react";
export function PresetGroup({
  levels,
  sentence,
  fold,
  dimmed = false,
  children,
}: {
  levels: ReactNode;
  sentence?: ReactNode;
  fold: { label: string; summary: string; changed: boolean; action: string; open: boolean; onToggle: () => void };
  dimmed?: boolean;
  children: ReactNode;
}) {
  const rows = useId();
  return (
    <div className="adpwrap">
      <div className={dimmed ? "adpv adoff" : "adpv"} inert={dimmed}>
        {levels}
        {sentence ? <p className="adpsum">{sentence}</p> : null}
      </div>
      <button type="button" className="adpmore" aria-expanded={fold.open} aria-controls={rows} onClick={fold.onToggle}>
        <span>{fold.label}</span>
        <em className={fold.changed ? "on" : undefined}>{fold.summary}</em>
        <b>{fold.action}</b>
      </button>
      <div className={fold.open ? "adprows on" : "adprows"}>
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
    <span className="adrec">
      {text}
      <button type="button" onClick={onUse}>
        {action}
      </button>
    </span>
  );
}
