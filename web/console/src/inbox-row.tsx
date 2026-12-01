import { Button, useFormat } from "@axiom/ui";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { kindTitle, leadOf, type Notice, noticeFacts } from "./inbox-data";
import s from "./inbox-row.module.css";

// The notices of a page or a dropdown, as the list the rows belong to.
export function NoticeList({ children }: { children: ReactNode }) {
  return <ul className={s.list}>{children}</ul>;
}

// One notice as the inbox page and the bell's dropdown show it: what happened, its one fact, when, and where to act on
// it. A kind this console has no title or page for is still shown, by its own name and without a link. Following the
// link reads the notice, because the person has seen it. onRead is left out where the row cannot mark itself.
export function NoticeRow({
  notice,
  currency,
  compact = false,
  onRead,
}: {
  notice: Notice;
  currency: string | undefined;
  compact?: boolean;
  onRead?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const unread = notice.read_at === undefined;
  const facts = noticeFacts(t, notice, format, currency);
  const lead = leadOf(notice.kind);
  const read = unread && onRead ? () => onRead(notice.id) : undefined;
  return (
    <li className={`${s.row} ${unread ? s.unread : ""} ${compact ? s.compact : ""}`}>
      <span className={s.dot} role="img" aria-label={t(unread ? "inbox.unread" : "inbox.read")} />
      <div className={s.body}>
        <span className={s.title}>{kindTitle(t, notice.kind)}</span>
        {facts ? <span className={s.facts}>{facts}</span> : null}
      </div>
      <time className={s.when} dateTime={notice.at}>
        {format.dateTimeMinute(new Date(notice.at))}
      </time>
      {compact ? null : (
        <div className={s.actions}>
          {lead ? (
            <Link to={lead.to} className={s.link} onClick={read}>
              {t(`inbox.link.${lead.link}`)}
            </Link>
          ) : null}
          {read ? (
            <Button size="sm" variant="ghost" onClick={read}>
              {t("inbox.markRead")}
            </Button>
          ) : null}
        </div>
      )}
    </li>
  );
}
