import type { ReactNode } from "react";
import { board } from "../board-classes";
import { classes } from "../classes";
import s from "./notice-row.module.css";

// The notices of a page or a dropdown, as the list the rows belong to.
export function NoticeList({ children }: { children: ReactNode }) {
  return <ul className={s.list}>{children}</ul>;
}

// One notice: what happened, its one fact, when, and what can be done about it. A compact row has no room for the
// actions beside it. The dot says whether it has been read, to a screen reader too.
export function NoticeRow({
  title,
  facts,
  at,
  atText,
  unread,
  stateLabel,
  compact = false,
  actions,
}: {
  title: string;
  facts?: string;
  at: string;
  atText: string;
  unread: boolean;
  stateLabel: string;
  compact?: boolean;
  actions?: ReactNode;
}) {
  return (
    <li className={classes(s.row, unread && s.unread, compact && s.compact)}>
      <span className={s.dot} role="img" aria-label={stateLabel} />
      <div className={s.body}>
        <span className={s.title}>{title}</span>
        {facts ? <span className={s.facts}>{facts}</span> : null}
      </div>
      <time className={s.when} dateTime={at}>
        {atText}
      </time>
      {compact || !actions ? null : <div className={s.actions}>{actions}</div>}
    </li>
  );
}

// A line of the dropdown that is not a notice: loading, a failure with its retry, or nothing yet.
export function NoticeNote({ children, role }: { children: ReactNode; role?: "alert" }) {
  return (
    <p className={s.facts} role={role}>
      {children}
    </p>
  );
}

// The links and buttons that close the dropdown, under a rule.
export function NoticeActions({ children }: { children: ReactNode }) {
  return (
    <>
      <i className={board.pmd} />
      <div className={s.actions}>{children}</div>
    </>
  );
}
