import { siteQuery } from "@axiom/login";
import { ActionButton, BarBell, Loading, NoticeActions, NoticeList, NoticeNote, TextLink } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { useInboxMarks } from "./inbox-actions";
import { loadingNotices, type Notice, shownCount } from "./inbox-data";
import { NoticeRow } from "./inbox-row";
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
  return (
    <BarBell
      open={open}
      onToggle={onToggle}
      label={unread > 0 ? t("inbox.bellUnread", { count: unread }) : t("inbox.bell")}
      count={unread}
      countText={shownCount(unread, t("inbox.more"))}
      heading={t("inbox.latest")}
    >
      <Latest unread={counts?.notices ?? 0} />
    </BarBell>
  );
}

function Latest({ unread }: { unread: number }) {
  const { t } = useTranslation();
  const currency = useQuery(siteQuery).data?.currency;
  const list = useInfiniteQuery(inboxQuery(false, latest));
  const marks = useInboxMarks();
  const notices = list.data?.pages[0]?.data ?? [];
  const rows = (shown: Notice[]) => (
    <NoticeList>
      {shown.map((notice) => (
        <NoticeRow key={notice.id} notice={notice} currency={currency} compact />
      ))}
    </NoticeList>
  );
  return (
    <>
      <Loading pending={list.isPending} skeleton={rows(loadingNotices)}>
        {() => (
          <>
            {list.isError ? (
              <NoticeNote role="alert">
                {t("inbox.loadFailed")}{" "}
                <ActionButton size="sm" variant="gho" onClick={() => list.refetch()}>
                  {t("inbox.retry")}
                </ActionButton>
              </NoticeNote>
            ) : null}
            {list.isSuccess && notices.length === 0 ? <NoticeNote>{t("inbox.empty")}</NoticeNote> : null}
            {rows(notices)}
          </>
        )}
      </Loading>
      <NoticeActions>
        <TextLink>
          <Link to="/notifications/inbox">{t("inbox.seeAll")}</Link>
        </TextLink>
        <ActionButton
          size="sm"
          variant="gho"
          disabled={unread === 0}
          pending={marks.allNotices.isPending}
          onClick={() => marks.allNotices.mutate()}
        >
          {unread === 0 ? t("inbox.allRead") : t("inbox.markAllRead")}
        </ActionButton>
      </NoticeActions>
    </>
  );
}
