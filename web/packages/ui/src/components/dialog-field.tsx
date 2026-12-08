import type { FormEventHandler, ReactNode } from "react";
import { consoleBoard as board } from "../board-classes";
import { classes } from "../classes";
import s from "./dialog-field.module.css";

export function DialogField({
  label,
  hint,
  invalid,
  children,
}: {
  label: string;
  hint: string;
  invalid: boolean;
  children: ReactNode;
}) {
  return (
    <div className={board.nkf}>
      <span className={board.nkl}>{label}</span>
      {children}
      <div className={invalid ? board.nkerr : board.nkhint}>{hint}</div>
    </div>
  );
}

export function DialogFold({
  open,
  onToggle,
  onEdit,
  title,
  summary,
  action,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  onEdit: FormEventHandler<HTMLDivElement>;
  title: string;
  summary: string;
  action: string;
  children: ReactNode;
}) {
  return (
    <div className={board.nkmore} onInput={onEdit} onChange={onEdit}>
      <button type="button" className={board.nkmh} aria-expanded={open} onClick={onToggle}>
        <b>{title}</b>
        <span>{summary}</span>
        <em>{action}</em>
      </button>
      <div className={classes(board.nkmb, s.body)} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
