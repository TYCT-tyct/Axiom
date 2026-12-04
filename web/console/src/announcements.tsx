import { ApiError } from "@axiom/api";
import ModelsCard from "@axiom/boards/AxApp/regions/ModelsCard";
import { Announcement, Loading, placeholderText, Text } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useInboxMarks } from "./inbox-actions";
import { announcementsQuery, inboxUnreadQuery } from "./queries";

// ReadFailed says why the list could not be read: a refusal of the permission, a node without announcements, or a
// failure worth another try.
function ReadFailed({ status, retry }: { status: number | undefined; retry: () => void }) {
  const { t } = useTranslation();
  const { t: common } = useTranslation("common");
  return (
    <div role="alert">
      <p>
        {status === 403
          ? common("state.forbiddenTitle")
          : t(status === 404 ? "announcements.unavailable" : "announcements.error")}
      </p>
      {status !== 403 && (
        <button type="button" onClick={retry}>
          {t("announcements.retry")}
        </button>
      )}
    </div>
  );
}

// Two announcements of a usual length, for the loading look.
const loadingItems = [16, 12].map((length) => (
  <Announcement key={length} title={placeholderText(length)}>
    <Text tone="muted">{placeholderText(length * 3)}</Text>
  </Announcement>
));

// General site information is read on demand, separately from mandatory account notices. The server keeps the user's
// own read marks (docs/domains/accounts.md「站内信箱」), and the inbox's unread count says whether any announcement is
// unread without reading the list; opening the list reads them all, as the inbox page's "mark all as read" does.
export function Announcements() {
  const { t } = useTranslation();
  const unread = (useQuery(inboxUnreadQuery).data?.announcements ?? 0) > 0;
  const marks = useInboxMarks();
  const [open, setOpen] = useState(false);
  const query = useQuery({
    ...announcementsQuery,
    enabled: open,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  const status = query.error instanceof ApiError ? query.error.status : undefined;
  const items = query.isSuccess ? query.data.data : undefined;
  function toggled(now: boolean) {
    setOpen(now);
    if (now && unread) marks.allAnnouncements.mutate();
  }
  return (
    <ModelsCard t={String}>
      <details data-announcements onToggle={(event) => toggled(event.currentTarget.open)}>
        <summary>
          {t("announcements.title")}
          {unread ? <span data-unread> {t("announcements.unread")}</span> : null}
        </summary>
        {/* A closed entry reads nothing, so it waits for nothing; what was read before stays under it. */}
        <Loading pending={open && query.isPending} skeleton={loadingItems}>
          {() => (
            <>
              {query.isError && <ReadFailed status={status} retry={() => query.refetch()} />}
              {query.isSuccess && items === undefined && <p>{t("announcements.unavailable")}</p>}
              {items?.length === 0 && <p>{t("announcements.empty")}</p>}
              {items?.map((item, index) => (
                <Announcement key={item.id ?? index} title={item.title ?? t("announcements.unavailable")}>
                  <Text tone="muted">{item.body ?? t("announcements.unavailable")}</Text>
                </Announcement>
              ))}
            </>
          )}
        </Loading>
      </details>
    </ModelsCard>
  );
}
