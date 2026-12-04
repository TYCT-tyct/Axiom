import type { Schemas } from "@axiom/api";
import { LoadMore, useErrors } from "@axiom/app";
import { siteQuery } from "@axiom/login";
import {
  ActionButton,
  Card,
  DataState,
  EmptyState,
  FormError,
  NoticeList,
  PageFrame,
  PageHead,
  type PageTab,
  PageTabs,
  SegmentedControl,
  Stack,
  Text,
  useFormat,
} from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useInboxMarks } from "../inbox-actions";
import { loadingNotices, type Notice } from "../inbox-data";
import { NoticeRow } from "../inbox-row";
import { announcementsQuery, inboxQuery, inboxUnreadQuery } from "../queries";

type Tab = "notices" | "announcements";

// The inbox (docs/domains/accounts.md「站内信箱」): the account's own notices, and beside them the site's announcements,
// each read on its own. The bell in the bar counts both.
export default function Inbox() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>("notices");
  const counts = useQuery(inboxUnreadQuery).data;
  const tabs: PageTab[] = [
    {
      label: t("inbox.notices"),
      count: counts?.notices,
      current: tab === "notices",
      onSelect: () => setTab("notices"),
    },
    {
      label: t("inbox.announcements"),
      count: counts?.announcements,
      current: tab === "announcements",
      onSelect: () => setTab("announcements"),
    },
  ];
  return (
    <PageFrame>
      <Stack>
        <PageHead
          title={t("inbox.title")}
          lede={t("inbox.lede")}
          actions={
            <ActionButton variant="gho" size="sm" asChild>
              <Link to="/notifications">{t("inbox.settings")}</Link>
            </ActionButton>
          }
        />
        <PageTabs label={t("inbox.tabs")} items={tabs} />
        {tab === "notices" ? <Notices /> : <AnnouncementList />}
      </Stack>
    </PageFrame>
  );
}

function Notices() {
  const { t } = useTranslation();
  const errors = useErrors();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const currency = useQuery(siteQuery).data?.currency;
  const list = useInfiniteQuery(inboxQuery(unreadOnly));
  const marks = useInboxMarks();
  const failure = marks.notice.error ?? marks.allNotices.error;
  return (
    <Stack>
      <Stack gap={8}>
        <SegmentedControl
          label={t("inbox.unreadOnly")}
          value={unreadOnly ? "unread" : "all"}
          options={[
            { value: "all", label: t("inbox.all") },
            { value: "unread", label: t("inbox.unread") },
          ]}
          onChange={(value) => setUnreadOnly(value === "unread")}
        />
        <ActionButton size="sm" pending={marks.allNotices.isPending} onClick={() => marks.allNotices.mutate()}>
          {t("inbox.markAllRead")}
        </ActionButton>
      </Stack>
      {failure ? <FormError>{errors.message(failure)}</FormError> : null}
      <DataState
        query={list}
        isEmpty={(data) => data.pages.every((page) => page.data.length === 0)}
        empty={
          <EmptyState title={t(unreadOnly ? "inbox.emptyUnread" : "inbox.empty")}>{t("inbox.hiddenHint")}</EmptyState>
        }
        skeleton={<NoticeCard notices={loadingNotices} currency={currency} />}
      >
        {(data) => (
          <>
            <NoticeCard
              notices={data.pages.flatMap((page) => page.data)}
              currency={currency}
              onRead={(id) => marks.notice.mutate(id)}
            />
            <LoadMore list={list} />
          </>
        )}
      </DataState>
    </Stack>
  );
}

function NoticeCard({
  notices,
  currency,
  onRead,
}: {
  notices: Notice[];
  currency: string | undefined;
  onRead?: (id: string) => void;
}) {
  return (
    <Card layout="flush">
      <NoticeList>
        {notices.map((notice) => (
          <NoticeRow key={notice.id} notice={notice} currency={currency} onRead={onRead} />
        ))}
      </NoticeList>
    </Card>
  );
}

function AnnouncementList() {
  const { t } = useTranslation();
  const errors = useErrors();
  const format = useFormat();
  const list = useQuery(announcementsQuery);
  const marks = useInboxMarks();
  const failure = marks.announcement.error ?? marks.allAnnouncements.error;
  return (
    <Stack>
      <ActionButton
        size="sm"
        pending={marks.allAnnouncements.isPending}
        onClick={() => marks.allAnnouncements.mutate()}
      >
        {t("inbox.markAllRead")}
      </ActionButton>
      {failure ? <FormError>{errors.message(failure)}</FormError> : null}
      <DataState
        query={list}
        isEmpty={(data) => (data.data ?? []).length === 0}
        empty={<EmptyState title={t("inbox.emptyAnnouncements")} />}
      >
        {(data) => (
          <Stack>
            {(data.data ?? []).map((item) => (
              <AnnouncementCard
                key={item.id}
                item={item}
                when={format}
                onRead={(id) => marks.announcement.mutate(id)}
              />
            ))}
          </Stack>
        )}
      </DataState>
    </Stack>
  );
}

function AnnouncementCard({
  item,
  when,
  onRead,
}: {
  item: Schemas["ReadableAnnouncement"];
  when: ReturnType<typeof useFormat>;
  onRead: (id: string) => void;
}) {
  const { t } = useTranslation();
  const unread = item.read_at === undefined;
  return (
    <Card
      title={item.title}
      lede={item.starts_at ? when.dateTimeMinute(new Date(item.starts_at)) : undefined}
      actions={
        unread && item.id ? (
          <ActionButton size="sm" variant="gho" onClick={() => onRead(item.id as string)}>
            {t("inbox.markRead")}
          </ActionButton>
        ) : (
          <Text tone="muted" size="sm">
            {t("inbox.read")}
          </Text>
        )
      }
    >
      <Text breaks>{item.body}</Text>
    </Card>
  );
}
