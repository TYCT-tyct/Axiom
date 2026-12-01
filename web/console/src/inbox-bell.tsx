import { siteQuery } from "@axiom/login";
import { ActionButton, Glyph } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { useInboxMarks } from "./inbox-actions";
import { shownCount } from "./inbox-data";
import { NoticeList, NoticeRow } from "./inbox-row";
import s from "./inbox-row.module.css";
import { inboxQuery, inboxUnreadQuery } from "./queries";

// How many of the latest notices the dropdown shows; the page has the rest.
const latest = 5;

// The bell in the bar (docs/frontend.md「站内信」): the count of what is unread, notices and announcements together,
// and a dropdown of the latest notices. The dropdown asks for them when it is opened, not with the first screen; the
// count is asked for always, and refreshes while the console is open. The bar's popover state is the shell's, so the
// one open at a time rule holds for this one too.
export function InboxBell({ open, onToggle }: { open: boolean; onToggle: (event: SyntheticEvent) => void }) {
  const { t } = useTranslation();
  const counts = useQuery(inboxUnreadQuery).data;
  const unread = (counts?.notices ?? 0) + (counts?.announcements ?? 0);
  const more = t("inbox.more");
  return (
    <div className="pw">
      <button
        className="ib qbell"
        type="button"
        onClick={onToggle}
        aria-label={unread > 0 ? t("inbox.bellUnread", { count: unread }) : t("inbox.bell")}
        aria-expanded={open}
      >
        <Glyph name="bell" size={20} />
        {unread > 0 ? (
          <span className="qbdg" aria-hidden="true">
            {shownCount(unread, more)}
          </span>
        ) : null}
      </button>
      <div className={`pm r qinbox ${open ? "open" : ""}`} data-shell="popover">
        {open ? <Latest unread={counts?.notices ?? 0} /> : null}
      </div>
    </div>
  );
}

function Latest({ unread }: { unread: number }) {
  const { t } = useTranslation();
  const currency = useQuery(siteQuery).data?.currency;
  const list = useInfiniteQuery(inboxQuery(false, latest));
  const marks = useInboxMarks();
  const notices = list.data?.pages[0]?.data ?? [];
  return (
    <>
      <span className="pmh">{t("inbox.latest")}</span>
      {list.isPending ? <p className={s.facts}>{t("inbox.loading")}</p> : null}
      {list.isError ? (
        <p role="alert" className={s.facts}>
          {t("inbox.loadFailed")}{" "}
          <ActionButton size="sm" variant="gho" onClick={() => list.refetch()}>
            {t("inbox.retry")}
          </ActionButton>
        </p>
      ) : null}
      {list.isSuccess && notices.length === 0 ? <p className={s.facts}>{t("inbox.empty")}</p> : null}
      <NoticeList>
        {notices.map((notice) => (
          <NoticeRow key={notice.id} notice={notice} currency={currency} compact />
        ))}
      </NoticeList>
      <i className="pmd" />
      <div className={s.actions}>
        <Link to="/notifications/inbox" className={s.link}>
          {t("inbox.seeAll")}
        </Link>
        <ActionButton
          size="sm"
          variant="gho"
          disabled={unread === 0}
          pending={marks.allNotices.isPending}
          onClick={() => marks.allNotices.mutate()}
        >
          {unread === 0 ? t("inbox.allRead") : t("inbox.markAllRead")}
        </ActionButton>
      </div>
    </>
  );
}
