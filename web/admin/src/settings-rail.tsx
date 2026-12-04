import { type AdminSchemas, ApiError } from "@axiom/api";
import { useErrors } from "@axiom/app";
import { ActionButton, InlineError, Loading, placeholderText, useFormat } from "@axiom/ui";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { eventLabel } from "./audit-events";
import { type Recent, recentDays, useRecentChanges } from "./setting-recent";
import type { CardInfo } from "./settings-cards";
import type { SettingDrafts } from "./settings-drafts";
import s from "./settings-layout.module.css";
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
  const { t } = useTranslation();
  return (
    <aside className={s.rail} aria-label={t("rail.label")}>
      {cards.length > 1 ? <PageCards drafts={drafts} cards={cards} rows={rows} /> : null}
      <Pending drafts={drafts} review={review} />
      <RecentChanges page={page} siteId={siteId} />
    </aside>
  );
}

// Scrolling to a card and lighting it for a moment.
function reveal(id: string) {
  const card = document.getElementById(id);
  if (!card) return;
  card.scrollIntoView({ block: "start", behavior: "smooth" });
  card.classList.add(s.flash as string);
  setTimeout(() => card.classList.remove(s.flash as string), 1600);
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
    <section>
      <h3>{t("rail.page")}</h3>
      <nav>
        {cards.map((card) => {
          const own = [...rows].filter(([, id]) => id === card.id).map(([key]) => key as K);
          const changed = own.filter((key) => drafts.dirty(key)).length;
          const note = changed
            ? t("rail.changedCount", { count: changed })
            : (card.note ?? (own.length ? t("rail.items", { count: own.length }) : ""));
          return (
            <button
              key={card.id}
              type="button"
              className={`${s.toc} ${changed ? s.changed : ""}`}
              onClick={() => reveal(card.id)}
            >
              <span className={s.name}>{card.title}</span>
              <em className={s.note}>{note}</em>
            </button>
          );
        })}
      </nav>
    </section>
  );
}

function Pending<K extends SettingKey>({ drafts, review }: { drafts: SettingDrafts<K>; review: () => void }) {
  const { t } = useTranslation();
  const changes = drafts.diff();
  const wrong = drafts.changed.filter(drafts.invalid).length;
  return (
    <section>
      <h3>
        {t("rail.pending")}
        {changes.length ? <em>{changes.length}</em> : null}
      </h3>
      {changes.length ? (
        <>
          {changes.map((change) => (
            <div key={change.label} className={s.change}>
              <b>{change.label}</b>
              <span>
                {change.before === "" ? null : <s>{change.before}</s>}
                {change.before === "" ? null : " → "}
                {change.after}
              </span>
            </div>
          ))}
          {wrong ? <p className={s.none}>{t("drafts.invalid", { count: wrong })}</p> : null}
          <div className={s.actions}>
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
          </div>
        </>
      ) : (
        <p className={s.none}>{t("rail.none")}</p>
      )}
    </section>
  );
}

function RecentChanges({ page, siteId }: { page: SettingsPage; siteId: AdminSchemas["SiteId"] | undefined }) {
  const { t } = useTranslation();
  const recent = useRecentChanges(page, siteId);
  return (
    <section>
      <h3>{t("rail.recent")}</h3>
      <Loading pending={recent.pending} skeleton={<RecentSkeleton />}>
        {() => <RecentBody recent={recent} />}
      </Loading>
      <Link to="/audit" className={s.link}>
        {t("rail.allChanges")}
      </Link>
    </section>
  );
}

function RecentSkeleton() {
  return (
    <div className={s.entry}>
      <b>{placeholderText(10)}</b>
      <span>{placeholderText(12)}</span>
    </div>
  );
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
      return <p className={s.none}>{t("rail.forbidden")}</p>;
    }
    return <InlineError>{t("rail.failed", { message: errors.message(recent.error) })}</InlineError>;
  }
  if (!recent.entries.length) return <p className={s.none}>{t("rail.noRecent", { days: recentDays })}</p>;
  return (
    <>
      {recent.entries.map((entry) => (
        <div key={entry.id} className={s.entry}>
          <b>{eventLabel(words, t("rail.unknownEvent"), entry.action).text}</b>
          <span>
            <Actor kind={entry.actor_kind} />
            {entry.at ? `, ${format.dateTime(new Date(entry.at))}` : ""}
          </span>
        </div>
      ))}
    </>
  );
}
