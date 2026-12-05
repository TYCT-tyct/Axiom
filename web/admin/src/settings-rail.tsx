import { type AdminSchemas, ApiError } from "@axiom/api";
import { useErrors } from "@axiom/app";
import {
  ActionButton,
  InlineError,
  Loading,
  lightCard,
  placeholderText,
  RailActions,
  RailChange,
  RailEntry,
  RailLink,
  RailNote,
  RailSection,
  RailTocItem,
  useFormat,
} from "@axiom/ui";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { eventLabel } from "./audit-events";
import { type Recent, recentDays, useRecentChanges } from "./setting-recent";
import type { CardInfo } from "./settings-cards";
import type { SettingDrafts } from "./settings-drafts";
import type { SettingKey, SettingsPage } from "./settings-registry";
import { say } from "./toasts";

type Rows = ReadonlyMap<SettingKey, string>;

// SettingsRail is the side column of a settings page: 这一页 (its cards, and where each stands), 还没提交 (the drafts as
// the bar at the bottom holds them) and 最近的修改 (the audit log's last entries for the page). It is shown on a computer
// only (settings-layout.module.css), as the design has it.
export function SettingsRail<K extends SettingKey>({
  drafts,
  page,
  siteId,
  cards,
  rows,
  review,
}: {
  drafts: SettingDrafts<K>;
  page: SettingsPage;
  siteId: AdminSchemas["SiteId"] | undefined;
  cards: readonly CardInfo[];
  rows: Rows;
  review: () => void;
}) {
  return (
    <>
      {cards.length > 1 ? <PageCards drafts={drafts} cards={cards} rows={rows} /> : null}
      <Pending drafts={drafts} review={review} />
      <RecentChanges page={page} siteId={siteId} />
    </>
  );
}

function PageCards<K extends SettingKey>({
  drafts,
  cards,
  rows,
}: {
  drafts: SettingDrafts<K>;
  cards: readonly CardInfo[];
  rows: Rows;
}) {
  const { t } = useTranslation();
  return (
    <RailSection title={t("rail.page")}>
      <nav>
        {cards.map((card) => {
          const own = [...rows].filter(([, id]) => id === card.id).map(([key]) => key as K);
          const changed = own.filter((key) => drafts.dirty(key)).length;
          const note = changed
            ? t("rail.changedCount", { count: changed })
            : (card.note ?? (own.length ? t("rail.items", { count: own.length }) : ""));
          return (
            <RailTocItem
              key={card.id}
              title={card.title}
              note={note}
              changed={changed > 0}
              onClick={() => lightCard(card.id)}
            />
          );
        })}
      </nav>
    </RailSection>
  );
}

function Pending<K extends SettingKey>({ drafts, review }: { drafts: SettingDrafts<K>; review: () => void }) {
  const { t } = useTranslation();
  const changes = drafts.diff();
  const wrong = drafts.changed.filter(drafts.invalid).length;
  return (
    <RailSection title={t("rail.pending")} count={changes.length}>
      {changes.length ? (
        <>
          {changes.map((change) => (
            <RailChange key={change.label} label={change.label} before={change.before} after={change.after} />
          ))}
          {wrong ? <RailNote>{t("drafts.invalid", { count: wrong })}</RailNote> : null}
          <RailActions>
            <ActionButton
              variant="gho"
              size="sm"
              onClick={() => {
                drafts.discard();
                say(t("drafts.discarded"));
              }}
            >
              {t("drafts.discard")}
            </ActionButton>
            <ActionButton variant="pri" size="sm" disabled={wrong > 0} onClick={review}>
              {t("drafts.review")}
            </ActionButton>
          </RailActions>
        </>
      ) : (
        <RailNote>{t("rail.none")}</RailNote>
      )}
    </RailSection>
  );
}

function RecentChanges({ page, siteId }: { page: SettingsPage; siteId: AdminSchemas["SiteId"] | undefined }) {
  const { t } = useTranslation();
  const recent = useRecentChanges(page, siteId);
  return (
    <RailSection title={t("rail.recent")}>
      <Loading pending={recent.pending} skeleton={<RecentSkeleton />}>
        {() => <RecentBody recent={recent} />}
      </Loading>
      <RailLink>
        <Link to="/audit">{t("rail.allChanges")}</Link>
      </RailLink>
    </RailSection>
  );
}

function RecentSkeleton() {
  return <RailEntry title={placeholderText(10)} detail={placeholderText(12)} />;
}

const actors = ["user", "operations_agent", "system", "management_key"] as const;

// Who made a change, in words; a kind the words do not know is shown as the log wrote it.
function Actor({ kind }: { kind: string | undefined }) {
  const { t } = useTranslation();
  const known = actors.find((actor) => actor === kind);
  return known ? t(`rail.actor.${known}`) : (kind ?? "—");
}

// What was changed last, or why that is not known: a failed read is said so (and a missing permission is told apart), and
// "nobody changed anything" is said only of a read that arrived.
function RecentBody({ recent }: { recent: Recent }) {
  const { t } = useTranslation();
  const errors = useErrors();
  const format = useFormat();
  const words = t("rail.events", { returnObjects: true }) as Record<string, string>;
  if (recent.error !== undefined) {
    if (recent.error instanceof ApiError && recent.error.status === 403) {
      return <RailNote>{t("rail.forbidden")}</RailNote>;
    }
    return <InlineError>{t("rail.failed", { message: errors.message(recent.error) })}</InlineError>;
  }
  if (!recent.entries.length) return <RailNote>{t("rail.noRecent", { days: recentDays })}</RailNote>;
  return (
    <>
      {recent.entries.map((entry) => (
        <RailEntry
          key={entry.id}
          title={eventLabel(words, t("rail.unknownEvent"), entry.action).text}
          detail={
            <>
              <Actor kind={entry.actor_kind} />
              {entry.at ? `, ${format.dateTime(new Date(entry.at))}` : ""}
            </>
          }
        />
      ))}
    </>
  );
}
