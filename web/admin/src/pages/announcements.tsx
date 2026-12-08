import { type AdminSchemas, adminApi, unwrapChange } from "@axiom/api";
import { LoadMore, toInstant, useErrors } from "@axiom/app";
import { AdminCard as Card, DataTable } from "@axiom/boards/ds";
import {
  ActionButton,
  Cluster,
  DataState,
  Dialog,
  EmptyState,
  Field,
  LinkButton,
  StatusDot,
  Text,
  TextArea,
  useFormat,
} from "@axiom/ui";
import { type InfiniteData, type UseInfiniteQueryResult, useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnnouncementNow, BannerPreview } from "../../../packages/boards/src/ds-admin-announcement";
import { stateAt, useClock } from "../announcement-clock";
import { ChangeDialog, type Problem } from "../change";
import { announcementsQuery } from "../content-queries";
import { useDuration } from "../durations";
import { useEveryPage } from "../every-page";
import en from "../locales/en/announcements";
import zh from "../locales/zh/announcements";
import { Code } from "../parts";
import { notBuilt } from "../plugins";
import { SiteContentPage } from "../site-content-page";

export const messages = { zh: { announcements: zh }, en: { announcements: en } };

type Item = AdminSchemas["AdminAnnouncement"];
type Live = UseInfiniteQueryResult<InfiniteData<AdminSchemas["AdminAnnouncementList"]>>;

const tones = { scheduled: "warn", showing: "ok", ended: "neutral", withdrawn: "neutral" } as const;

// What the dialog open over the page is: a new announcement (given one to copy, with its words in), or the end of one
// that is showing or waiting.
type Edit = { kind: "publish"; copy?: Item } | { kind: "withdraw"; row: Item } | { kind: "lookup" };

// 发布公告 sits in the page's head, as the board draws it, so the page holds which dialog is open; the head shows it only
// to whom the page shows (SiteContentPage), and its dialog opens once the site is read.
export default function Announcements() {
  const { t } = useTranslation();
  const [edit, setEdit] = useState<Edit>();
  return (
    <SiteContentPage
      route="ann"
      title={t("shell.nav.announcements")}
      actions={
        <ActionButton variant="pri" icon="plus" onClick={() => setEdit({ kind: "publish" })}>
          {t("announcements.publish")}
        </ActionButton>
      }
    >
      {(siteId) => <Current siteId={siteId} edit={edit} setEdit={setEdit} />}
    </SiteContentPage>
  );
}

// The announcements of the site: what its users see now, and all of them (adPg_ann in admin_pages_d.js). A node that has
// no list yet (501) shows the page as it is before any announcement: publishing still works. What the board also draws
// (type, where and to whom it shows, who has read it, mail) the contract has no field for, so it is not drawn.
function Current({
  siteId,
  edit,
  setEdit,
}: {
  siteId: string;
  edit: Edit | undefined;
  setEdit: (edit: Edit | undefined) => void;
}) {
  const { t } = useTranslation();
  const { list, live, queued, now, rows, known } = useAnnouncements(siteId);
  const none = <EmptyState title={t("announcements.empty.title")}>{t("announcements.empty.body")}</EmptyState>;
  return (
    <>
      {notBuilt(list.error) ? (
        none
      ) : (
        <DataState query={list} isEmpty={() => rows.length === 0} empty={none}>
          {() => (
            <>
              <Preview
                rows={known.toSorted((a, b) => b.starts_at.localeCompare(a.starts_at))}
                live={live}
                queued={queued}
                now={now}
                onEdit={setEdit}
              />
              <Card
                title={t("announcements.listTitle")}
                layout="flush"
                actions={
                  <ActionButton onClick={() => setEdit({ kind: "lookup" })}>{t("announcements.byId")}</ActionButton>
                }
              >
                <AnnouncementTable rows={rows} onEdit={setEdit} />
                <LoadMore list={list} />
              </Card>
            </>
          )}
        </DataState>
      )}
      {edit?.kind === "publish" ? (
        <Publish siteId={siteId} copy={edit.copy} onClose={() => setEdit(undefined)} />
      ) : null}
      {edit?.kind === "lookup" ? (
        <WithdrawLookup
          rows={known}
          onPick={(row) => setEdit({ kind: "withdraw", row })}
          onClose={() => setEdit(undefined)}
        />
      ) : null}
      {edit?.kind === "withdraw" ? <Withdraw row={edit.row} onClose={() => setEdit(undefined)} /> : null}
    </>
  );
}

// What ends an announcement: one that is showing is withdrawn, one that is waiting is cancelled (the dialog says what each
// means); one that is over has nothing to end.
const ending = (row: Item) => (row.state === "showing" ? "withdraw" : row.state === "scheduled" ? "cancel" : undefined);

function AnnouncementTable({ rows, onEdit }: { rows: Item[]; onEdit: (edit: Edit) => void }) {
  const { t } = useTranslation();
  const format = useFormat();
  return (
    <DataTable<Item>
      label={t("announcements.listTitle")}
      rows={rows}
      rowKey={(row) => row.id}
      columns={[
        {
          key: "title",
          header: t("shell.nav.announcements"),
          cell: (row) => (
            <>
              {row.title}
              <Text as="div" size="sm" tone="faint" lines={2}>
                {row.body}
              </Text>
            </>
          ),
        },
        {
          key: "range",
          header: t("announcements.col.range"),
          from: "md",
          cell: (row) =>
            t("announcements.range", {
              from: format.shortDateTime(new Date(row.starts_at)),
              to: format.shortDateTime(new Date(row.ends_at)),
            }),
        },
        {
          key: "state",
          header: t("announcements.state.label"),
          under: true,
          cell: (row) => <StatusDot tone={tones[row.state]}>{t(`announcements.state.${row.state}`)}</StatusDot>,
        },
        {
          key: "actions",
          header: "",
          under: true,
          cell: (row) => {
            const end = ending(row);
            return (
              <Cluster>
                {end ? (
                  <ActionButton size="sm" onClick={() => onEdit({ kind: "withdraw", row })}>
                    {t(end === "withdraw" ? "announcements.withdrawNow" : "announcements.cancel")}
                  </ActionButton>
                ) : null}
                <LinkButton onClick={() => onEdit({ kind: "publish", copy: row })}>
                  {t("announcements.copy")}
                </LinkButton>
              </Cluster>
            );
          },
        },
      ]}
    />
  );
}

// What users see now, drawn as the console draws it. The list is newest start first, so the first one showing is the
// newest; the others follow it in turn. One that has not started is not shown, only counted.
function Preview({
  rows,
  live,
  queued,
  now,
  onEdit,
}: {
  rows: Item[];
  live: Live;
  queued: Live;
  now: number;
  onEdit: (edit: Edit) => void;
}) {
  const { t } = useTranslation();
  const showing = rows.filter((row) => row.state === "showing");
  const waiting = rows.filter((row) => row.state === "scheduled");
  const shown = showing[0];
  const more = showing.length - 1;
  return (
    <AnnouncementNow
      heading={t("announcements.preview.title")}
      preview={
        shown ? (
          <BannerPreview title={shown.title} body={shown.body} />
        ) : wholeRead(live).status === "success" ? (
          <BannerPreview none={t("announcements.preview.none")} />
        ) : undefined
      }
      facts={
        shown
          ? [[t("announcements.preview.autoWithdraw"), <AutoWithdraw key="end" shown={shown} now={now} />]]
          : undefined
      }
      actions={shown ? <ShownActions shown={shown} onEdit={onEdit} /> : undefined}
    >
      {shown ? (
        <Text size="sm" tone="muted">
          {t("announcements.preview.where")}
          {more > 0
            ? ` ${t(live.hasNextPage ? "announcements.preview.moreAtLeast" : "announcements.preview.more", { count: more })}`
            : ""}
        </Text>
      ) : (
        <NoneShowing live={live} noneWaiting={queued.isSuccess && !queued.hasNextPage && waiting.length === 0} />
      )}
      <Waiting queued={queued} waiting={waiting} />
    </AnnouncementNow>
  );
}

// When the announcement showing comes down, and in how long: the minutes left, whole ones, as the clock moves them.
function AutoWithdraw({ shown, now }: { shown: Item; now: number }) {
  const { t } = useTranslation();
  const format = useFormat();
  const duration = useDuration();
  return t("announcements.preview.until", {
    at: format.shortDateTime(new Date(shown.ends_at)),
    left: duration(Math.ceil(Math.max(0, Date.parse(shown.ends_at) - now) / 60_000) * 60),
  });
}

function ShownActions({ shown, onEdit }: { shown: Item; onEdit: (edit: Edit) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <ActionButton size="sm" onClick={() => onEdit({ kind: "withdraw", row: shown })}>
        {t("announcements.withdrawNow")}
      </ActionButton>
      <LinkButton onClick={() => onEdit({ kind: "publish", copy: shown })}>{t("announcements.copy")}</LinkButton>
    </>
  );
}

// How many announcements wait to start, and when the soonest does. The soonest start is in the pages not yet in while
// more are to come, so only a count that can still grow is told then.
function Waiting({ queued, waiting }: { queued: Live; waiting: Item[] }) {
  const { t } = useTranslation();
  const format = useFormat();
  const next = waiting.reduce<Item | undefined>(
    (soonest, row) => (soonest && soonest.starts_at <= row.starts_at ? soonest : row),
    undefined,
  );
  return (
    <DataState query={queued}>
      {() =>
        queued.hasNextPage ? (
          <Text size="sm" tone="faint">
            {t("announcements.preview.waitingAtLeast", { count: waiting.length })}
          </Text>
        ) : next ? (
          <Text size="sm" tone="faint">
            {t("announcements.preview.waiting", {
              count: waiting.length,
              at: format.shortDateTime(new Date(next.starts_at)),
            })}
          </Text>
        ) : null
      }
    </DataState>
  );
}

// A paged read is whole when no page is left: until then it is still being read, and a later page that failed leaves it
// failed, as far as "none" is concerned.
const wholeRead = (read: Live): Live =>
  read.hasNextPage && read.status === "success"
    ? ({ ...read, status: read.isFetchNextPageError ? "error" : "pending" } as unknown as Live)
    : read;

// Nothing is said of what shows until the read of what shows has answered: loading is not none, and a failed read is a
// failure. That none is the frame's own words; here is what to do about it.
function NoneShowing({ live, noneWaiting }: { live: Live; noneWaiting: boolean }) {
  const { t } = useTranslation();
  return (
    <DataState query={wholeRead(live)}>
      {() =>
        noneWaiting ? (
          <Text size="sm" tone="faint">
            {t("announcements.preview.noneHint")}
          </Text>
        ) : null
      }
    </DataState>
  );
}

function Publish({ siteId, copy, onClose }: { siteId: string; copy?: Item; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ChangeDialog
      operation={`announcement-publish:${siteId}`}
      title={t("announcements.publish")}
      action={t("announcements.publish")}
      fields={(error) => <PublishFields error={error} copy={copy} />}
      read={(values): Omit<AdminSchemas["AnnouncementRequest"], "site_id" | "reason"> | Problem => {
        const title = values.title?.trim();
        const body = values.body?.trim();
        const starts_at = toInstant(values.starts_at);
        const ends_at = toInstant(values.ends_at);
        if (!title || !body || !starts_at || !ends_at || ends_at <= starts_at)
          return { problem: t("announcements.invalid") };
        return { title, body, starts_at, ends_at };
      }}
      send={(content, { key, reason }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/announcements", {
            params: { header: { "Idempotency-Key": key } },
            body: { site_id: siteId, ...content, reason },
          }),
        )
      }
      done={(row) => (row.id ? <Code>{row.id}</Code> : null)}
      onClose={onClose}
    />
  );
}

// A copy brings the words of the announcement it was made from; when it shows is for the person to set again.
function PublishFields({ error, copy }: { error: unknown; copy?: Item }) {
  const { t } = useTranslation();
  const errors = useErrors();
  return (
    <>
      <Field
        name="title"
        label={t("announcements.title")}
        defaultValue={copy?.title}
        maxLength={200}
        error={errors.field(error, "title")}
      />
      <TextArea
        name="body"
        label={t("announcements.body")}
        defaultValue={copy?.body}
        rows={6}
        maxLength={20_000}
        error={errors.field(error, "body")}
      />
      <Field
        name="starts_at"
        label={t("announcements.starts")}
        type="datetime-local"
        error={errors.field(error, "starts_at")}
      />
      <Field
        name="ends_at"
        label={t("announcements.ends")}
        type="datetime-local"
        error={errors.field(error, "ends_at")}
      />
    </>
  );
}

// An end has no way back: no undo is offered, and the dialog says so. A showing announcement is withdrawn, which makes
// the banner disappear at once; one waiting to start is cancelled, which only means it will never show.
function Withdraw({ row, onClose }: { row: Item; onClose: () => void }) {
  const { t } = useTranslation();
  const word = row.state === "scheduled" ? "cancel" : "withdraw";
  return (
    <ChangeDialog
      operation={`announcement-withdraw:${row.site_id}:${row.id}`}
      title={t(`announcements.${word}Title`)}
      action={t(word === "cancel" ? "announcements.cancelAction" : "announcements.withdraw")}
      danger
      intro={<Code>{row.id}</Code>}
      diff={[
        {
          label: row.title,
          before: t(`announcements.state.${row.state}`),
          after: t("announcements.state.withdrawn"),
        },
      ]}
      warn={t(`announcements.${word}Warn`)}
      read={() => row.id}
      send={(id, { key, reason }) =>
        unwrapChange(
          adminApi.POST("/api/admin/v1/announcements/{announcement_id}/withdraw", {
            params: { path: { announcement_id: id }, header: { "Idempotency-Key": key } },
            body: { reason },
          }),
        )
      }
      toast={() => t(word === "cancel" ? "announcements.cancelledToast" : "announcements.withdrawnToast")}
      done={(result) => (result.id ? <Code>{result.id}</Code> : null)}
      onClose={onClose}
    />
  );
}

function WithdrawLookup({ rows, onPick, onClose }: { rows: Item[]; onPick: (row: Item) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [id, setId] = useState("");
  const row = rows.find((item) => item.id === id.trim() && ending(item));
  return (
    <Dialog title={t("announcements.byId")} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (row) onPick(row);
        }}
      >
        <Field label={t("announcements.id")} value={id} onChange={(event) => setId(event.target.value)} />
        <ActionButton type="submit" disabled={!row}>
          {t("announcements.withdraw")}
        </ActionButton>
      </form>
    </Dialog>
  );
}

function useAnnouncements(siteId: string) {
  const list = useInfiniteQuery(announcementsQuery(siteId));
  // What shows now is asked for by its state: the list is newest start first, and a page of it can be all waiting ones.
  const live = useInfiniteQuery(announcementsQuery(siteId, "showing"));
  // Those waiting to start are counted from every page of their own state, not from the newest page of the list.
  const queued = useInfiniteQuery(announcementsQuery(siteId, "scheduled"));
  useEveryPage(queued);
  useEveryPage(live);
  const read = list.data?.pages.flatMap((page) => page.data) ?? [];
  const pagesOf = (query: Live) => query.data?.pages.flatMap((page) => page.data) ?? [];
  const known = new Map([...read, ...pagesOf(live), ...pagesOf(queued)].map((one) => [one.id, one]));
  // Where each stands follows the clock, not the moment it was read.
  const now = useClock([...known.values()].flatMap((one) => [Date.parse(one.starts_at), Date.parse(one.ends_at)]));
  const stand = (one: Item): Item => ({ ...one, state: stateAt(one, now) });
  return { list, live, queued, now, rows: read.map(stand), known: [...known.values()].map(stand) };
}
