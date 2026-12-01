import { Button, TextLink, NoticeRow as UiNoticeRow, useFormat } from "@axiom/ui";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { kindTitle, leadOf, type Notice, noticeFacts } from "./inbox-data";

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
  const { t, i18n } = useTranslation();
  const format = useFormat();
  const unread = notice.read_at === undefined;
  const lead = leadOf(notice.kind);
  const read = unread && onRead ? () => onRead(notice.id) : undefined;
  return (
    <UiNoticeRow
      title={kindTitle(t, notice.kind)}
      facts={noticeFacts(t, notice, format, currency, i18n.language) || undefined}
      at={notice.at}
      atText={format.dateTimeMinute(new Date(notice.at))}
      unread={unread}
      stateLabel={t(unread ? "inbox.unread" : "inbox.read")}
      compact={compact}
      actions={
        <>
          {lead ? (
            <TextLink>
              <Link to={lead.to} onClick={read}>
                {t(`inbox.link.${lead.link}`)}
              </Link>
            </TextLink>
          ) : null}
          {read ? (
            <Button size="sm" variant="ghost" onClick={read}>
              {t("inbox.markRead")}
            </Button>
          ) : null}
        </>
      }
    />
  );
}
